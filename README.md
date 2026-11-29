# Co-host

Co-host is an AI co-host for live shopping. Sellers on Whatnot, TikTok Shop and YouTube Live run the whole show alone: they hold the product, talk, run the auction and read chat at the same time. When a buyer asks "is that the 1st edition?" or "where's the flaw?", the question scrolls away, and people don't bid on what they don't understand. Co-host answers on screen. It turns every lot into a precise, labelled vector card, puts it on stream, and zooms onto the exact detail the buyer asked about.

Nobody draws these cards by hand. An agent researches each lot, writes the facts with their sources, and asks **F13 Espresso** for a labelled vector drawing. The seller approves the card, and it goes on air through OBS. During the show, the seller can ask for a new picture out loud or with a phone snap, and Co-host draws it while the show goes on.

**▶ 2-minute video:** [Loom](https://www.loom.com/share/4b358968fe2449efa7ffd455bef59ff6) · **Pitch and business case:** [docs](https://claude.ai/artifact/QzNdxqtHprSTkEbuUcUJcQ)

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
    <td>The approved card on the OBS overlay. Press <code>1</code>–<code>4</code> and the view zooms 3× onto a fact's label and stays sharp. Details in <a href="#a-tour-of-the-app">A tour of the app</a>.</td>
  </tr>
</table>

## Contents

1. [How the co-host agent works](#how-the-co-host-agent-works)
2. [One lot, start to finish](#one-lot-start-to-finish)
3. [One live cue, start to finish](#one-live-cue-start-to-finish)
4. [A tour of the app](#a-tour-of-the-app): Home, Products & cards, Overlay library, Live, phone remote, OBS, partners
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

## A tour of the app

All screenshots below come from the app running locally on the prebuilt demo data with no API keys set. The console has four pages in the left sidebar: **Home**, **Products & cards**, **Overlay library** and **Live**. The sidebar also shows a status dot for each partner, the OBS overlay URL and the QR code for the phone remote.

### Home

![Home page: the "What should Co-host draw?" box with Voice Cue and Ask, stats, demo quick start and ClickHouse analytics](docs/screenshots/08-home.png)

- **What should Co-host draw?** Type any request, such as "map of the German mints" or "compare 2K vs 1080p", and press **Ask Co-host**. Gemini first checks the overlay library for a card that already answers it, which is instant. If none fits, Gemini writes an F13 request with the right wording ("labelled diagram of…", "map of… with X marked", "bar chart of…") and F13 draws it in the background. The result lands in the Live page's ready tray. It never goes on stream by itself.
- **Voice Cue.** Hold the yellow button and speak. The audio streams to **Gradium** realtime speech-to-text, which gets the show's product names as keywords so names like "Glurak" are recognised. The transcript then runs through the same library-first route as a typed request.
- **Stats.** Cards approved out of all products, the number of overlays in the library, and the average F13 draw time.
- **Quick start.** **Load 5 Demo Products** imports a Whatnot-style show with a Pokémon card, a football jersey, an ice-cream maker, Crocs and a doorbell camera.
- **Live show analytics.** Every cue, highlight, question and snap is logged to **ClickHouse**. Without a ClickHouse URL the events stay in a local buffer, as in this screenshot.
- **Connections.** The sidebar dots turn green when a partner is set up in `.env`. Red means a required key (F13, Gemini, Tavily) is missing, and grey means an optional partner (Gradium, ClickHouse) isn't set. These screenshots were taken with no keys.

### Products & cards

![Products & cards: the show's products on the left; facts with sources, condition chips and the approved F13 vector card on the right](docs/screenshots/09-products-cards.png)

This is where each lot is prepared before the show.

1. **Import.** Click **+ Import CSV / List** and paste a Whatnot CSV export or one product per line. Each product gets a status: *to review* or *approved*.
2. **Research & Draw.** Pick a product and click **Research & Draw Card**. The button says **Re-research & Draw** once a card exists.
   - **Tavily** searches the web for the product.
   - **Gemini** turns the results into up to four notable facts. Each fact keeps its source link, shown under the fact.
   - Gemini writes the F13 request, and **F13 Espresso** draws one clean vector SVG with real `<text>` labels. It's called with `labels: true`, the label language you pick (**EN/DE labels**), and `photo: true`, which returns a photo in the same frame for the photo wipe on stream.
   - If the same product is already in the library, the card is reused and nothing is redrawn.
3. **Facts to labels.** Gemini matches each fact to one label that F13 actually drew, for example fact 1 "CGC Pristine 10 Gold Label" → `grade label`. The dropdown under each fact lets you change it, and **Test** zooms the overlay onto that label right away. Gemini can only pick from the extracted labels. If none fits, the fact gets "No label highlight" instead of a made-up one.
4. **Condition.** Chips set the state (New, Refurbished, Used), the grade, the packaging and the flaws. They appear as pills on stream.
5. **Edit and redraw.** The **F13 request** box under the card is editable. **Redraw SVG Only** keeps the researched facts and only calls F13 again with your edited wording, which is useful when you want a different angle or fewer labels.
6. **Approve.** **Approve Card** saves it to the overlay library. Only approved cards can go on air.
7. **Attach Product Photo** (optional) gives the agent a photo of the real item. Cards built from a photo carry an **Illustration** badge so buyers don't mistake the drawing for the item.

### Overlay library

![Overlay library: every saved vector card across all shows, with Show on Air buttons](docs/screenshots/10-overlay-library.png)

Every saved card from every show and every live request is here: drawings, maps (German euro mints) and charts (2 € mintage by mint mark, silver price trend, how a coin is minted). Each tile shows its kind, where it came from (*library* or *live*) and how many labels F13 drew.

- **Search** filters by title.
- **Show on Air** sends the card to the OBS overlay at once. Live requests use this library first, which is why a repeat question is instant.
- **×** removes a card from the library. **Hide Overlay** clears the stream.

### Live

![Live page: run of show, the 9:16 OBS monitor with the card and condition pills, effect controls, and the Ask Co-host panel with the ready tray](docs/screenshots/11-live.png)

The Live page is what the seller keeps open during the show. It has three columns.

**Run of show (left).** The show's products in order. Click one to make it active, or switch shows with the dropdown at the top.

**Live in OBS now (middle).** The monitor mirrors the OBS Browser Source in real time, with an **ON AIR** banner when something is showing.

- **Move and resize.** Drag the card inside the monitor to move it, and drag any yellow corner handle to resize it from 35 % to 340 %. OBS follows as you drag.
- **🧲 Assemble.** The card builds itself on stream: every F13 vector part flies in one after another until the drawing is complete.
- **🎨↔📷 slider.** Wipes between F13's photo and the vector drawing with a split line, while the labels stay sharp on top. Drag it by hand, or press **✨ Wipe** to animate the reveal. It needs a card drawn with `photo: true`. Older cards need one **Redraw SVG Only** first. Whenever the photo is visible, the overlay adds an **Illustration** badge.
- **Sticker.** Floats the drawing straight over the camera with no white box behind it.
- **3× Zoom.** When a label is highlighted, the overlay zooms 3× onto it. Because the card is a vector, it stays sharp.
- **Condition pills.** The state, grade, packaging and flaw chips under the effect bar update the pills next to the card on stream (yellow state, violet grade, white box, green check, red flaw). Flaw buttons under the monitor put a red marker on a part of the drawing.
- **Fact buttons.** Under the monitor, **Space Show Card** and one button per fact with its label, matching the hotkeys.

**Hotkeys.** They work whenever the Live page is open and you aren't typing in a field. They sit on the left of a German QWERTZ keyboard so one hand can stay on the product.

| Key | What it does |
|---|---|
| `Space` | Show the active product's approved card, or hide it if it's already showing |
| `1`–`4` | Zoom onto the label linked to fact 1–4 and show the fact as a caption. If a library card or live request is on air, `1`–`4` cycle through its own labels instead. Press the same key again to zoom back out |
| `←` / `→` | Previous or next product in the run of show |
| `Esc` | Hide the overlay at once |

**Ask Co-host (right).** Type a request and press **Ask**, hold **🎙️ Voice** to say it through Gradium, or press **📸 Snap** to upload a photo of a product. A snap is named by Gemini, Tavily looks for a clean reference photo, and F13 draws a labelled card from it. Each request appears in the **Recent** tray as *queued → drawing → ready* (or *failed*), with its draw time. Nothing goes on air until you press **Show on Air**. **Saved Library** shows the same cards as the Overlay library page.

<table>
  <tr>
    <th width="50%">On air, with condition pills</th>
    <th width="50%">Fact 1 pressed: 3× zoom onto <code>grade label</code></th>
  </tr>
  <tr>
    <td><img src="docs/screenshots/12-overlay-on-air.png" alt="The Charizard slab card on the overlay with state, grade, box, check and flaw pills"></td>
    <td><img src="docs/screenshots/13-overlay-zoom-grade-label.png" alt="The overlay zoomed 3x onto the highlighted grade label"></td>
  </tr>
  <tr>
    <th>Photo ↔ vector wipe at 50 %</th>
    <th>Assemble, mid-animation</th>
  </tr>
  <tr>
    <td><img src="docs/screenshots/14-overlay-photo-wipe.png" alt="Split-screen wipe: F13 photo on the left, the vector drawing on the right, labels on top"></td>
    <td><img src="docs/screenshots/15-overlay-assemble.png" alt="Vector parts flying in to assemble the card"></td>
  </tr>
</table>

<table>
  <tr>
    <td width="55%"><img src="docs/screenshots/17-overlay-flaw-spot.png" alt="The card with a red flaw spot on the slab corner and condition pills Used, Excellent, Graded Slab and a Light Scratches flaw"></td>
    <td><b>Red flaw spot.</b> Under the Live monitor, the flaw buttons list the card's own F13 labels. Click one, here <b>slab corner</b>, and that exact part is circled in red on stream. The condition chips update the pills at the same time, and a flaw turns its pill red.</td>
  </tr>
</table>

### Phone remote

<img src="docs/screenshots/18-phone-remote-ask.png" width="240" align="right" alt="The phone remote, Ask Co-host tab: Voice, Snap, a text box and recent cards with Show buttons">
<img src="docs/screenshots/16-phone-remote.png" width="240" align="right" alt="The phone remote: active product, condition pills, fact buttons 1-4, Show Product, Hide OBS, Prev and Next">

Scan the QR code in the console sidebar with a phone on the same Wi-Fi. The link carries a per-session key, and the phone can't send commands without it.

- **Show** tab: the active product with its condition pills, the four fact buttons (the same as keys `1`–`4`), **Show Product**, **Hide OBS**, **Prev** and **Next**. **3× ON** and **ON AIR** at the top show the current state. *Spec, Flaws & Red Spot Marker* opens the condition and flaw controls.
- **Ask Co-host** tab: hold **Voice** to speak a cue, or **Snap** with the phone camera to draw what you're holding.
- **Library** tab: put any saved card on air.

The phone is the easiest way to run the show while your hands are on the product. iPhones only allow the microphone over HTTPS, so for voice on an iPhone paste an HTTPS tunnel URL into the box under the QR code.

<br clear="right">

### Streaming with OBS

Co-host doesn't touch the video. OBS mixes your camera with the overlay page.

1. In OBS, add your camera as a **Video Capture Device**. That can be a laptop or desktop webcam, a USB camera, or a phone used as a webcam (for example through the OBS virtual camera or a phone camera app).
2. Add a **Browser** source on top with the URL from **Copy OBS URL** (`http://localhost:3013/overlay`) at your canvas size, for example 1080×1920 for vertical live-shopping apps or 1920×1080 for landscape. The page is transparent, so only the card shows over the camera.
3. Stream from OBS to Whatnot, TikTok Shop or YouTube Live as usual.

From then on the console hotkeys, the phone remote and the voice cue all control what OBS shows, live, over Server-Sent Events. **Preview OBS Overlay** opens the same page in a browser tab for a quick check.

### How the partners connect

```text
            ┌──────── before the show ────────┐        ┌──────────── during the show ────────────┐
CSV / list → Tavily (sources) → Gemini (facts, F13 request) → F13 Espresso (labelled SVG + photo)
                                                   │                                    │
                                     Gemini maps facts → labels             seller approves → library
                                                                                        │
  voice → Gradium STT ─┐                                                                ▼
  typed request ───────┼→ Gemini: library hit? ── yes → ready tray → Show on Air → OBS overlay (SSE)
  phone snap ──────────┘                       └─ no → F13 draws in background ┘
                                                                                        │
                                            every cue, highlight, ask and snap → ClickHouse
```

| Partner | Where it's used in the app |
|---|---|
| **F13 Espresso** | Draws every card on Products & cards (Research & Draw, Redraw SVG Only), every live request from Ask, Voice and Snap, and the matching photo for the wipe. Always called from the server as a background job |
| **Google Gemini** | Writes the facts from Tavily's sources, writes the F13 request, maps each fact to a real label, decides whether a live request is already in the library, and names snapped products |
| **Tavily** | Finds the web sources behind every fact, and a clean reference photo for snaps |
| **Gradium** | Realtime speech-to-text for **Voice Cue** on Home, **Voice** on Live, and the phone remote |
| **ClickHouse** | Logs cues, highlights, questions and snaps. The analytics panel on Home reads them back |
| **Aikido** | Scanned the repository. See [Security and grounding](#security-and-grounding) |

## Security and grounding

- **Keys** stay on the server. They are read from `.env`, never logged and never sent to the browser.
- **SVG** is sanitised twice: on the server before it's saved (`src/security.mjs`), and in the browser before it's rendered (`public/svg-stage.js`). Scripts, `foreignObject`, event handlers and external links are removed.
- **Text** from the CSV, Gemini, Tavily and chat is escaped before it's shown on stream.
- **The phone remote** needs a per-session key from the QR code, compared in constant time and only shown to localhost. The QR code is generated locally.
- **Facts** keep their sources. Prices come only from the seller's own data, never from the web.
- **Aikido** scanned the repository. The findings, the fixes and the one accepted risk are in [`SECURITY.md`](SECURITY.md). The final scan of the latest main (29 Nov, 13:33) shows 0 critical, 0 high, 1 medium and 2 low issues, with 13 ignored.

![Aikido final scan of Co-Host: 0 critical, 0 high, 1 medium, 2 low, 13 ignored](docs/screenshots/19-aikido-final-scan.png)

![Aikido dashboard after the fixes](docs/screenshots/07-aikido-dashboard.png)

## What we used

| Partner | What it does | Where in the app | When it runs |
|---|---|---|---|
| **F13 Espresso** | draws every labelled vector card, from text or a reference photo, in 55 label languages, plus maps and charts; also returns an aligned photo for the wipe | Products & cards (**Research & Draw**, **Redraw SVG Only**), Ask Co-host, Snap | before the show, and on request during it, as background jobs |
| **Google DeepMind Gemini** | writes the facts and the F13 request, maps each fact to a real label, checks photos, and routes voice and text cues | Products & cards (facts, request), Ask Co-host, voice cues | before the show, and on every live request |
| **[Tavily](https://www.tavily.com/)** | finds the sources behind every fact, with links | Products & cards (the source links under each fact) | before the show |
| **Gradium** | realtime speech-to-text for hands-free cues | **🎙️ Voice** on Home, Live and the phone remote | during the show |
| **[ClickHouse](https://clickhouse.com/)** | logs every card shown, highlight, question and snap | Home (**Live Show Analytics**) | all the time; falls back to memory |
| **[Aikido](https://www.aikido.dev/)** | scanned the repository for vulnerabilities | [`SECURITY.md`](SECURITY.md) | during development |

Around them: **OBS Studio** shows the overlay as a Browser Source, and the app itself is Node.js 20+, Express 5 and Server-Sent Events, with plain HTML, CSS and JS pages and no build step.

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
