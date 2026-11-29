# Co-host

Co-host is an AI co-host for live-shopping sellers. A seller on Whatnot or TikTok Shop runs the whole show alone: they hold the item, talk, run the auction and read chat at the same time. When a buyer asks "which mint mark is that?", the phone camera can't show a 2 mm letter on a coin, and the question scrolls away. Co-host puts a clean, labelled picture of the exact detail on stream, on cue.

Nobody draws these cards by hand. Before the show, Co-host researches every lot, writes a request for **F13 Espresso**, and gets back a labelled vector card the seller approves. During the show, one key press zooms the card onto the label a buyer asked about. New pictures ("show a map of the German mints") come in by voice from the seller's phone and go on air after one tap.

**▶ 2-minute demo:** _add Loom link_

**Code:** https://github.com/Ahmed-Sohail2000/Co-Host

<table>
  <tr>
    <th width="50%">The seller's console</th>
    <th width="50%">On stream, zoomed onto one detail</th>
  </tr>
  <tr>
    <td><img src="docs/screenshots/01-console.png" alt="The console: the run of show, the active lot's card, its facts with sources, and the ready tray"></td>
    <td><img src="docs/screenshots/03-overlay-zoom.png" alt="The OBS overlay zoomed three times onto the 'Rand' label of a 2 euro coin card"></td>
  </tr>
  <tr>
    <td>Import the lots, let Co-host research and draw them, approve each card. The <b>Live</b> view holds the hotkeys, the "Ask Co-host" box and the ready tray.</td>
    <td>The OBS Browser Source. A fact key (<code>1</code>–<code>4</code>) zooms the F13 card onto "Rand" (edge). It stays sharp, because the card is vector, not pixels.</td>
  </tr>
</table>

## Contents

1. [How Co-host works](#how-co-host-works)
2. [One card, start to finish](#one-card-start-to-finish)
3. [The live show](#the-live-show)
4. [Why F13 makes this possible](#why-f13-makes-this-possible)
5. [Trust and security](#trust-and-security)
6. [What we used](#what-we-used)
7. [Project layout](#project-layout)
8. [Running it](#running-it)
9. [Team](#team)
10. [Credits](#credits)

## How Co-host works

Every lot goes through the same pipeline before the show. Each step runs as a background job and pushes its status (`queued → drawing → ready → failed`) to every screen over Server-Sent Events, so nothing blocks.

```mermaid
flowchart LR
    csv["Whatnot CSV<br/>or a pasted list"] --> tavily["Tavily<br/>sources for the lot"]
    tavily --> gemini["Gemini<br/>up to 4 facts with sources,<br/>plus the F13 request"]
    gemini --> f13["F13 Espresso<br/>labelled SVG card<br/>(and an aligned photo)"]
    f13 --> approve["Seller approves"]
    approve --> library[("Card library")]
    library --> overlay["OBS overlay<br/>on air"]
```

| Stage | Who does it | In → out | Code |
|---|---|---|---|
| Import | the seller | Whatnot CSV or a pasted list → lots with title, condition, notes | `src/csvImport.mjs` |
| Research | Tavily | a lot → 4 sources with URLs, plus candidate images | `src/research.mjs` |
| Write | Gemini (JSON mode) | sources → up to 4 buyer-facing facts, each tied to its source, and one F13 request | `src/llm.mjs`, `src/requestWriter.mjs` |
| Draw | F13 Espresso | the request → one SVG with real `<text>` labels, optionally a photo in the same frame | `src/f13.mjs`, `src/jobs.mjs` |
| Map | Gemini, limited to real labels | each fact → one label that exists in the SVG, or none | `src/llm.mjs` |
| Approve | the seller | the card, the facts and their sources → the library | console |
| Air | the overlay | the card → OBS, with zoom, captions, stamps and condition pills | `public/svg-stage.js`, `public/overlay.js` |

**The words choose the picture.** F13 draws whatever the request describes, so the request writer picks the wording: "a detailed vector drawing of…" for an item, "map of… with X marked" for places, "bar chart of…: A 12, B 30" for numbers.

## One card, start to finish

One lot from the prebuilt demo show (`data/shows`):

> **2007 Germany 2 Euro Treaty of Rome A** · 50th Anniversary Treaty of Rome commemorative 2 Euro coin · XF · Mint mark A (Berlin)

**The request writer** turned it into this request for F13:

```json
{
  "request": "A detailed vector drawing of the 2007 German 2 Euro Treaty of Rome commemorative coin, featuring the Michelangelo-inspired paving design of the Piazza del Campidoglio, the 'A' mint mark, and the 12 stars on the outer ring.",
  "labels": true,
  "language": "en"
}
```

**F13 drew it in 63 seconds** and returned nine labels: *mint mark A, number 2, outer ring, paving stone, building, outer star, year, flag, flagpole*.

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/06-card-treaty-of-rome.png" alt="The F13 card: a 2 euro coin with nine labels, including mint mark A, paving stone and year"></td>
    <td>
      <b>The facts were mapped to real labels only.</b> Facts 1, 3 and 4 were tied to <i>paving stone</i>, <i>mint mark A</i> and <i>year</i>. Fact 2 matched no label, so it stays a caption without a zoom.
      <br><br>
      <b>On air</b>, pressing <code>3</code> zooms the card onto the "A" with that fact as the caption. The condition pills show <i>New · No Box · Light Scratches</i> from the seller's own notes.
    </td>
  </tr>
</table>

## The live show

During the show the seller never leaves the stream. Everything is a key press, a tap on the phone, or a sentence.

```mermaid
flowchart LR
    hot["Hotkeys<br/>Space · 1–4 · ← →"] --> state
    phone["Phone remote<br/>QR code, same Wi-Fi"] --> state
    voice["Voice cue<br/>Gradium speech-to-text"] --> route{"Library<br/>has it?"}
    route -->|yes, instant| state
    route -->|no| draw["F13 draws it<br/>in the background"] --> tray["Ready tray<br/>one tap to air"] --> state
    state["Server state"] -->|SSE| overlay["OBS overlay"]
    state -->|SSE| console["Console"]
    state --> ch[("ClickHouse<br/>what buyers ask about")]
```

| Key | Action |
|---|---|
| `Space` | Put the active card on air, or take it off |
| `1`–`4` | Zoom 3× onto fact 1–4's label, with a caption bar |
| `Esc` | Hide the overlay |
| `←` / `→` | Previous / next lot |

The overlay also does **auto-assemble** (the card builds itself as it comes on air), a **Photo ↔ Vector wipe** with the labels kept on top, red **flaw spots**, `SOLD!` / `AUTHENTIC` stamps, and five layouts including a 9:16 vertical one.

<table>
  <tr>
    <th width="50%">A live request: "show a map of the German mints"</th>
    <th width="50%">The phone remote</th>
  </tr>
  <tr>
    <td><img src="docs/screenshots/04-overlay-map.png" alt="An F13 map of Germany with the five euro mints marked"></td>
    <td align="center"><img src="docs/screenshots/05-phone-remote.png" width="260" alt="The phone remote with Show, Ask and Library tabs"></td>
  </tr>
</table>

## Why F13 makes this possible

F13 returns a real SVG, where every label is a `<text>` element with a leader line to its part. Co-host reads that structure to find each label's position. That is what makes the lossless zoom, the highlight, the flaw spots and the assemble animation possible, and why a highlight can only point at something that is really in the picture. A raster image can't do any of this.

## Trust and security

**What goes on stream is traceable.**

- Every fact keeps its sources, and the seller approves every card before it can go on air.
- Highlights only use labels found in the SVG. If none matches, Co-host says so instead of inventing one.
- Prices come only from the seller's own sales data, never from web guesses.
- Cards built on F13's photo carry an **Illustration** badge, so buyers don't mistake them for the real item.

**The code was scanned with Aikido**, and every finding was fixed or documented in [SECURITY.md](SECURITY.md):

- `helmet` with a strict Content Security Policy: scripts only from the app itself, no inline scripts or `on*` handlers.
- Every SVG goes through DOMPurify before it is shown.
- Show and card ids are checked before any file is read, and card SVGs are fetched only from the same origin.
- The phone remote needs a per-session key from the QR code. The QR code is generated locally.
- API keys stay on the server and never reach the browser.

## What we used

| Part | Tool | What it does |
|---|---|---|
| Cards | **F13 Espresso** | draws every card, map and chart, with labels in 55 languages and an optional aligned photo |
| Facts | **Google DeepMind Gemini** | writes the facts and the F13 request, maps facts to labels, routes voice cues |
| Research | **Tavily** | finds the sources behind every fact |
| Voice | **Gradium** | realtime speech-to-text for voice cues from the phone |
| Analytics | **ClickHouse** | logs every cue, highlight and question during the show |
| Security | **Aikido** | scanned the repository; findings fixed in [SECURITY.md](SECURITY.md) |
| App | Node.js 20+, Express 5, Server-Sent Events, plain HTML/CSS/JS | no build step |
| Stream | OBS Studio Browser Source | shows the overlay on stream |

## Project layout

```
.
├── server.mjs              # Express server, routes, SSE, security headers
├── src/
│   ├── f13.mjs             # F13 Espresso calls, label extraction
│   ├── jobs.mjs            # background draw jobs with status
│   ├── llm.mjs             # Gemini: facts, label mapping, cue routing
│   ├── requestWriter.mjs   # Gemini: writes the F13 request
│   ├── research.mjs        # Tavily
│   ├── gradium.mjs         # Gradium speech-to-text over WebSocket
│   ├── clickhouse.mjs      # analytics, with an in-memory fallback
│   ├── security.mjs        # remote key, loopback check, SVG sanitiser
│   └── store.mjs           # shows, cards and library as JSON files
├── public/                 # console (/), OBS overlay (/overlay), phone remote (/remote)
├── data/                   # prebuilt demo shows, cards and library
├── tests/                  # unit and functional tests (node --test)
├── samples/                # sample F13 SVGs and a Whatnot CSV
├── docs/screenshots/       # README images
├── reference/              # the F13 Espresso playground this started from
└── archive/                # earlier versions, including the AI Studio app
```

## Running it

You need Node.js 20 or newer, and API keys for F13 Espresso, Gemini and Tavily. Gradium and ClickHouse are optional: without them, voice cues are off and analytics stay in memory.

```sh
git clone https://github.com/Ahmed-Sohail2000/Co-Host.git
cd Co-Host
npm install
cp .env.example .env      # fill in the keys; git ignores .env
npm test                  # 10 unit and functional tests
npm run dev
```

Open `http://localhost:3014/` for the console (or the `PORT` in your `.env`), `/overlay?preview=1` to preview the overlay in a browser, and add `/overlay` as a 1920×1080 Browser Source in OBS. Scan the QR code in the console's sidebar to open the phone remote; the phone must be on the same Wi-Fi.

**Demo in 60 seconds:** click **Load 5 Demo Products** (or import `samples/whatnot-test-lots.csv`), click **Prepare** on a lot, **Approve** the card, then go to **Live** and press `Space`, then `1`–`4`.

| Variable | Needed | For |
|---|---|---|
| `ESPRESSO_API_KEY` | yes | F13 Espresso (keys last 48 hours) |
| `GEMINI_API_KEY`, `GEMINI_MODEL` | yes | Gemini (default `gemini-3-flash-preview`) |
| `TAVILY_API_KEY` | yes | research |
| `GRADIUM_API_KEY` | optional | voice cues |
| `CLICKHOUSE_URL`, `CLICKHOUSE_USER`, `CLICKHOUSE_PASSWORD` | optional | analytics |
| `REMOTE_KEY` | optional | a fixed phone-remote key (random per run otherwise) |
| `PORT` | optional | default `3013` in code, `3014` in `.env.example` |

`GET /api/health` shows which partner keys are set.

## Team

Co-host was built at **Big Berlin Hack** in Berlin, 28–29 November 2026, for the F13 track:

- [Ahmed-Sohail2000](https://github.com/Ahmed-Sohail2000): product, pitch, security review and integration
- Thinh: the console, the OBS overlay and the live-show engine

## Credits

- **Cards, maps and charts** drawn with F13 Espresso.
- **Facts and routing** by Google DeepMind Gemini; **research** with [Tavily](https://www.tavily.com/); **voice** with Gradium; **analytics** on [ClickHouse Cloud](https://clickhouse.com).
- **Security scan** by [Aikido](https://www.aikido.dev).
- **Fonts**: [IBM Plex Sans and IBM Plex Mono](https://fonts.google.com/specimen/IBM+Plex+Sans) from Google Fonts.
- Item names in the demo data (Pokémon, Nike, Disney and others) are trademarks of their owners and appear only as example lots.
- Thanks to Tech: Europe for running the hackathon.

Licensed under [MIT](LICENSE).
