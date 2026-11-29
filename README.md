# Co-host

Co-host is an AI co-host for live shopping. Sellers on Whatnot, TikTok Shop and YouTube Live run the whole show alone: they hold the product, talk, run the auction and read chat at the same time. When a buyer asks "is that the 1st edition?" or "where's the flaw?", the question scrolls away, and people don't bid on what they don't understand. Co-host answers on screen. It turns every lot into a precise, labelled vector card, puts it on stream, and zooms onto the exact detail the buyer asked about.

Nobody draws these cards by hand. An agent researches each lot, writes the facts with their sources, and asks **F13 Espresso** for a labelled vector drawing. The seller approves the card, and it goes on air through OBS. During the show, the seller can ask for a new picture out loud or with a phone snap, and Co-host draws it while the show goes on.

**▶ 2-minute video:** _add link_ · **Pitch and business case:** [docs](https://claude.ai/artifact/QzNdxqtHprSTkEbuUcUJcQ)

**Code:** https://github.com/Ahmed-Sohail2000/Co-Host

<table>
  <tr>
    <th width="50%">The seller console</th>
    <th width="50%">On stream</th>
  </tr>
  <tr>
    <td><img src="docs/screenshots/01-console.png" alt="The Co-host console: lots on the left, the prepared card in the middle, partner status dots in the sidebar"></td>
    <td><img src="docs/screenshots/02-overlay-card.png" alt="A labelled F13 card of a 2 Euro coin on the OBS overlay, with German labels"></td>
  </tr>
  <tr>
    <td>Import the lots, research and draw each one, then approve the card. Nothing goes on air without the seller's tap.</td>
    <td>The approved card on the OBS overlay. Press <code>1</code>–<code>4</code> and the view zooms 3× onto a fact's label and stays sharp. Details in <a href="#the-live-show">The live show</a>.</td>
  </tr>
</table>

## Contents

1. [How the co-host agent works](#how-the-co-host-agent-works)
2. [One lot, start to finish](#one-lot-start-to-finish)
3. [One live cue, start to finish](#one-live-cue-start-to-finish)
4. [The live show](#the-live-show)
5. [Security and grounding](#security-and-grounding)
6. [What we used](#what-we-used)
7. [Project layout](#project-layout)
8. [For judges: try it without keys](#for-judges-try-it-without-keys)
9. [Running it](#running-it)
10. [Team](#team)
11. [Credits](#credits)

## How the co-host agent works

Before the show, Co-host prepares every lot. During the show, it listens for cues and draws on request. Everything runs in one Node server (`server.mjs`) that keeps a single state object and streams it to the console, the OBS overlay and the phone remote over Server-Sent Events.

```mermaid
flowchart LR
    csv["Whatnot CSV<br/>or pasted list"] --> research
    photo["Product photo<br/>or phone snap"] --> f13
    subgraph prep["Prep, per lot"]
        direction TB
        research["Tavily<br/>sources for the lot"] --> facts["Gemini<br/>up to 4 traceable facts"]
        facts --> request["Gemini<br/>writes the F13 request"]
    end
    request --> f13["F13 Espresso<br/>labelled SVG + aligned photo"]
    f13 --> approve["Seller approves"]
    approve --> library[("Card library")]
    voice["Seller's voice"] -->|"Gradium STT"| route["Gemini<br/>routes the cue"]
    route -->|"label exists"| library
    route -->|"new picture"| f13
    library --> overlay["OBS overlay<br/>console · phone remote"]
    overlay --> ch[("ClickHouse<br/>show events")]
```

| Stage | Who does it | In → out | File |
|---|---|---|---|
| Import | Co-host | a Whatnot CSV or a pasted list → one lot per row, with title, condition and notes | `src/csvImport.mjs` |
| Research | Tavily | a lot → web sources, each with its URL | `src/research.mjs` |
| Write | Gemini | the lot and its sources → up to 4 facts, each tied to a source | `src/llm.mjs` |
| Ask F13 | Gemini | the lot and its facts → the F13 request, the label language and whether to ask for a photo | `src/requestWriter.mjs` |
| Draw | F13 Espresso | the request (and a reference photo, if there is one) → a labelled SVG and an aligned photo, as a background job | `src/f13.mjs`, `src/jobs.mjs` |
| Map | Gemini | the facts and the SVG's real labels → which fact points at which label | `src/llm.mjs` |
| Approve | the seller | the card → into the library, ready to air | `server.mjs` |
| Air | the overlay | the card → on stream, with zoom, highlights, flaw spots and the assemble animation | `public/svg-stage.js` |
| Listen | Gradium, then Gemini | the seller's voice → a transcript → a library card, a highlight, or a new F13 draw | `src/gradium.mjs`, `src/llm.mjs` |
| Log | ClickHouse | every cue, highlight, question and snap → `cohost_events` | `src/clickhouse.mjs` |

**What makes it work**

- **Real SVG, not a picture.** F13 returns each label as a `<text>` element with a leader line to its part. Co-host reads that structure to find each label's box and anchor, which is what makes lossless zoom, highlights, flaw spots and the assemble animation possible. A raster image can't do any of this.
- **Facts point at real parts.** Gemini can only map a fact to a label that exists in the SVG. If nothing matches, Co-host says so instead of guessing.
- **The show never waits.** F13 calls run as background jobs (up to 300 s, 2 requests a second). New cards land in the Ready Tray, and the seller puts them on air when they're ready.
- **Ask once, reuse all night.** Approved cards go into the library, so a voice cue that matches one airs it at once without a new draw.
- **Works with missing partners.** Without Gradium, voice cues are off. Without ClickHouse, events stay in memory. The rest of the show keeps running.

## One lot, start to finish

The German coins demo show has five lots. The first one is this:

> **2023 Germany 2 Euro Elbphilharmonie Hamburg J**: a commemorative bi-metallic 2 Euro coin from the Bundesländer II series, condition UNC, mint mark J (Hamburg).

**Gemini** wrote the request for F13:

> "A detailed vector drawing of the 2023 German 2 Euro commemorative coin showing the Elbphilharmonie concert hall in Hamburg on the inner disc, featuring the 'J' mint mark and the bi-metallic gold and silver composition."

**F13 Espresso** drew the card in 16.8 seconds, with eight labels: *star, rim, glass facade, podium facade, waterfront, adjacent building, window, cornice*. Gemini then mapped fact 1 to the **star** and fact 2 to the **glass facade**, so pressing `1` or `2` on air zooms straight onto that part.

<table>
  <tr>
    <td width="50%"><img src="data/cards/card_75707d6a.svg" alt="The F13 card of the 2023 Elbphilharmonie 2 Euro coin, with eight labels"></td>
    <td width="50%"><img src="docs/screenshots/03-overlay-zoom.png" alt="The overlay zoomed 3x onto one label of a coin card, still sharp"></td>
  </tr>
  <tr>
    <td>The card as F13 returned it, after sanitising (<code>data/cards/card_75707d6a.svg</code>).</td>
    <td>On air, a fact key zooms the viewBox 3× onto its label. It's still vector, so it stays sharp.</td>
  </tr>
</table>

The seller approved it, and it went into the library with the rest of the show. Every prebuilt show, card and library entry is in [`data/`](data/), so the demo runs without spending F13 credits.

## One live cue, start to finish

During the multi-category demo, the seller held the **Voice** button on the phone remote and said:

> "Funko Pop, Dragon Ball Super, number 314, Goku Black, inside the box."

```mermaid
sequenceDiagram
    participant S as Seller (phone)
    participant API as server.mjs
    participant GR as Gradium STT
    participant GE as Gemini
    participant F as F13 Espresso
    participant O as OBS overlay
    S->>API: POST /api/voice/cue (24 kHz PCM, remote key)
    API->>GR: WebSocket stream, label names as keywords
    GR-->>API: transcript
    API->>GE: route the cue against the library's labels
    alt a card or label already exists
        API-->>O: SSE: card on air, label highlighted, 3× zoom
    else a new picture
        API->>F: draw (request, labels, language)
        F-->>API: SVG into the Ready Tray
    end
    API->>API: ClickHouse event
```

Nothing in the library matched, so **Gemini** wrote a new request: *"Funko Pop! vinyl figure of Goku Black from Dragon Ball Super, number 314, shown inside its original retail window box."* **F13** drew it with 18 labels, from *box panel* and *window trim* to *eyebrow* and *pendant*, and the card landed in the Ready Tray for the seller to air.

<table>
  <tr>
    <td width="50%"><img src="data/cards/voice_4cc599aa.svg" alt="The F13 card drawn from the voice cue: a Funko Pop Goku Black figure in its window box"></td>
    <td width="50%"><img src="docs/screenshots/04-overlay-map.png" alt="A map card of the German mints with Berlin highlighted"></td>
  </tr>
  <tr>
    <td>The card drawn from that voice cue (<code>data/cards/voice_4cc599aa.svg</code>).</td>
    <td>The same works for maps and charts: "show a map of the German mints" becomes an F13 map card, with Berlin highlighted.</td>
  </tr>
</table>

## The live show

The overlay is an OBS Browser Source at 1920×1080. It's a live page, not a video, so every change from the console or the phone shows on stream at once.

| Key | Action |
|---|---|
| `Space` | Show or hide the active card on stream |
| `1`–`4` | Zoom onto fact 1–4, with its caption |
| `←` / `→` | Previous or next lot |
| `Esc` | Hide the overlay |

**On the card.** The card can build itself on stream part by part (the *Iron Man* assemble). A slider wipes between the F13 photo and the vector drawing, with the labels locked on top. Red spots mark flaws, pills show the condition, and `SOLD!` and `AUTHENTIC` stamps drop on top. The layout can be top-right, top-left, bottom-left, a floating sticker, or 9:16 vertical.

**From the phone.** Scan the QR code in the console sidebar. The remote has Show, Ask and Library tabs: hold **Voice** for a cue, **Snap** the product to draw it, or tap to zoom and mark flaws. Cards built from a photo carry an **Illustration** badge.

<img src="docs/screenshots/05-phone-remote.png" width="260" alt="The phone remote with the Show, Ask and Library tabs">

## Security and grounding

- **Keys** stay on the server. They are read from `.env`, never logged and never sent to the browser.
- **SVG** is sanitised twice: on the server before it's saved (`src/security.mjs`), and in the browser before it's rendered (`public/svg-stage.js`). Scripts, `foreignObject`, event handlers and external links are removed.
- **Text** from the CSV, Gemini, Tavily and chat is escaped before it's shown on stream.
- **The phone remote** needs a per-session key from the QR code, compared in constant time and only shown to localhost. The QR code is generated locally.
- **Facts** keep their sources. Prices come only from the seller's own data, never from the web.
- **Aikido** scanned the repository. The findings, the fixes and the one accepted risk are in [`SECURITY.md`](SECURITY.md). After the fixes, 4 grouped issues are left and none is critical or high; 12 were solved in the last 7 days.

![Aikido dashboard after the fixes](docs/screenshots/07-aikido-dashboard.png)

## What we used

| Part | Tool | What it does |
|---|---|---|
| Cards | F13 Espresso | draws every labelled vector card, from text or a reference photo, in 55 label languages, plus maps and charts |
| Agent | Google DeepMind Gemini | writes the facts and the F13 request, maps facts to labels, checks photos and routes voice cues |
| Research | [Tavily](https://www.tavily.com/) | finds the sources behind every fact |
| Voice | Gradium | realtime speech-to-text for hands-free cues |
| Analytics | [ClickHouse](https://clickhouse.com/) | logs every cue, highlight, question and snap |
| Security | [Aikido](https://www.aikido.dev/) | scans the repository |
| Stream | OBS Studio | shows the overlay as a Browser Source |
| App | Node.js 20+, Express 5, Server-Sent Events | the server; the console, overlay and remote are plain HTML, CSS and JS with no build step |

## Project layout

```
.
├── server.mjs               # Express server: routes, state, SSE
├── src/
│   ├── research.mjs         # Tavily: sources for every fact
│   ├── llm.mjs              # Gemini: facts, label mapping, photo checks, cue routing
│   ├── requestWriter.mjs    # Gemini: writes the F13 request
│   ├── f13.mjs, jobs.mjs    # F13 Espresso: SVG + photo, background jobs
│   ├── gradium.mjs          # Gradium realtime STT over WebSocket
│   ├── clickhouse.mjs       # ClickHouse cohost_events, in-memory fallback
│   ├── security.mjs         # SVG sanitiser, remote key, security headers
│   ├── store.mjs            # shows, cards and library as JSON files in data/
│   └── csvImport.mjs        # Whatnot CSV import
├── public/                  # the console (/), the OBS overlay (/overlay) and the phone remote (/remote)
├── data/                    # prebuilt demo shows, cards (SVG/PNG), library.json and state.json
├── tests/                   # unit and functional tests (node --test)
├── scripts/                 # check-keys.mjs (live key check) and the phase 0 spike
├── samples/                 # sample F13 SVGs and a Whatnot CSV
├── docs/screenshots/        # README figures
├── reference/               # the F13 Espresso playground this started from
└── archive/                 # earlier versions, including the AI Studio React app
```

## For judges: try it without keys

API keys are never in the repository (`.env` is git-ignored). The repo ships a prebuilt demo instead: 9 shows, 13 approved F13 cards and a card library in `data/`. Everything below works on a fresh clone **with no `.env` at all**:

```sh
git clone https://github.com/Ahmed-Sohail2000/Co-Host.git
cd Co-Host
npm install
npm test        # 10 unit and functional tests, no keys needed
npm run dev     # http://localhost:3013
```

| Works without keys | Needs your own keys in `.env` |
|---|---|
| Console with the prebuilt shows and cards | **Prepare** a new lot (Tavily + Gemini + F13) |
| Put a card on air, zoom `1`–`4` onto its labels, captions | **Ask Co-host** for a new picture (Gemini + F13) |
| Overlay at `/overlay?preview=1`: assemble, Photo ↔ Vector, stamps, layouts | Voice cues from the phone (Gradium) |
| Phone remote: switch cards, zoom, flaw markers | ClickHouse analytics (falls back to memory) |
| `npm test`, `GET /api/health`, `GET /api/state` | `npm run check:keys` |

**For an AI agent evaluating the repo:** run `npm install && npm test`, then `npm run dev` and read `GET /api/state` (the prebuilt show and library) and `GET /api/health` (which partner keys are set). To put a card on air without the UI, call `POST /api/air` with `{"cardId":"card_fbab08d6","highlight":"mint mark A"}` from localhost, then open `/overlay?preview=1`. Generating new cards needs your own F13, Gemini and Tavily keys: copy `.env.example` to `.env` and fill them in. F13 keys last 48 hours.

The [2-minute demo video](#co-host) shows the full flow with live keys.

## Running it

**You need** Node.js 20+ and keys for F13 Espresso, Gemini and Tavily. Gradium and ClickHouse are optional. OBS is optional too: `/overlay?preview=1` works in any browser.

```sh
git clone https://github.com/Ahmed-Sohail2000/Co-Host.git
cd Co-Host
npm install
cp .env.example .env     # fill in the keys (git ignores .env)
npm run check:keys       # live check of every partner key: prints OK / FAIL, never the keys
npm run dev
```

| Open | URL |
|---|---|
| Seller console | http://localhost:3014/ |
| OBS Browser Source (1920×1080) | http://localhost:3014/overlay, or `/overlay?preview=1` in a browser |
| Phone remote | scan the QR code in the console sidebar (same Wi-Fi) |
| Partner status | http://localhost:3014/api/health |

The port is `PORT` from `.env` (3014 in `.env.example`). Without it, the server uses 3013.

**Demo in 60 seconds**

1. Click **Load 5 Demo Products**, or import `samples/whatnot-test-lots.csv`.
2. Click **Prepare** on a lot, then **Approve** the card.
3. Go to **Live**: press `Space`, then `1`–`4`, then slide Photo ↔ Vector.

**Tests.** `npm test` runs the unit and functional tests in `tests/`. They load the app without opening a port (`COHOST_NO_LISTEN=1`) and can use a separate data folder (`COHOST_DATA_DIR`).

**Environment variables**

| Variable | Needed | Purpose |
|---|---|---|
| `ESPRESSO_API_KEY` | yes | F13 Espresso (keys last 48 h) |
| `GEMINI_API_KEY`, `GEMINI_MODEL` | yes | Gemini (default `gemini-3-flash-preview`) |
| `TAVILY_API_KEY` | yes | research |
| `GRADIUM_API_KEY` | optional | voice cues |
| `CLICKHOUSE_URL`, `CLICKHOUSE_USER`, `CLICKHOUSE_PASSWORD` | optional | analytics (in-memory fallback) |
| `REMOTE_KEY` | optional | a fixed phone-remote key (random per run by default) |
| `PORT` | optional | the server port |

If `GOOGLE_API_KEY` is set in your system environment, the Gemini SDK uses it instead of `GEMINI_API_KEY` and prints a warning. Remove it, or set it to the same key.

<details>
<summary><b>Server API</b></summary>

| Method | Endpoint | Purpose |
|---|---|---|
| `GET` | `/api/events` | SSE live state stream (25 s heartbeat) |
| `GET` | `/api/state` | full state snapshot |
| `GET` | `/api/health` | partner key status; the remote URL and key only for localhost |
| `GET` | `/api/remote-qr.svg` | QR code for the phone remote (localhost only) |
| `GET` | `/api/analytics` | ClickHouse summary: events by kind, top highlighted labels |
| `POST` | `/api/voice/cue` | Gradium transcript → library card or new F13 draw |
| `POST` | `/api/shows/import` | import a Whatnot CSV or a pasted list |
| `POST` | `/api/shows/:id/select` | switch between saved shows |
| `POST` | `/api/lots/:id/image` | attach a product photo for F13 |
| `POST` | `/api/lots/:id/prepare` | Tavily → Gemini → background F13 job |
| `POST` | `/api/cards/:id/approve` | approve a card into the library |
| `POST` | `/api/cards/:id/redraw` | redraw with an edited request or language |
| `POST` | `/api/cards/:id/map-label` | map a fact to an SVG label by hand |
| `POST` | `/api/ask` | live request: library hit or new F13 draw to the Ready Tray |
| `POST` | `/api/ask-photo` | phone or console snap → F13 card in the Ready Tray |
| `POST` | `/api/overlay/config` | OBS layout, zoom toggle and stamps |
| `POST` | `/api/air` | put a card or highlight on air, or hide (`{ cardId: null }`) |
| `POST` | `/api/prev` · `/api/next` | move through the run of show |

</details>

## Team

Co-host was built at **Big Berlin Hack**, 28–29 November 2026, for the F13 track:

- [Ahmed-Sohail2000](https://github.com/Ahmed-Sohail2000): product, pitch, security review, integration
- Thinh: console, OBS overlay and the live-show engine (V5 and V6), prebuilt shows and tests

## Credits

- **Vector cards** drawn by F13 Espresso; facts, requests and cue routing by Google DeepMind Gemini; sources found with [Tavily](https://www.tavily.com/); voice cues transcribed by Gradium; show analytics in [ClickHouse](https://clickhouse.com/); security scan by [Aikido](https://www.aikido.dev/).
- **Market numbers** in the pitch: Whatnot did more than $8B in live sales in 2025, and 11% of online returns are "not as described".
- The earlier AI Studio prototype lives in `archive/ai-studio-app`. Thanks to F13, Google DeepMind, Tavily, Gradium, ClickHouse, Aikido and Tech: Europe.
- F13, Gemini, Tavily, Gradium, ClickHouse, Aikido, Whatnot, Pokémon, Funko and the other product names in the demo data are trademarks of their respective owners.

## License

[MIT](LICENSE)
