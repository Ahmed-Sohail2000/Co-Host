# Co-host — product spec & build plan

> Hackathon: Big Berlin Hack, F13 track. Now: Sat 28 Nov, evening. **Opt-in deadline Sun 29 Nov 14:00 · Live demos 15:30.**
> Rule for the night: **demo-safe beats feature-rich.** Every phase ends with something that works on its own.

---

## 1. The product in one paragraph

Live sellers can't answer every chat question while running an auction, and new buyers don't bid on what they don't understand. **Co-host** preps a clear, labelled graphic for every lot before the show (researched, drawn by F13, approved by the seller), lets the seller put it on stream and **highlight one feature on cue** with a hotkey or phone, and can **draw new graphics live** on request. Today coins; the same engine works for sneakers, watches and trading cards.

**Pitch line:** *"Every live seller deserves a co-host."*

## 2. Screens (from the mockups)

| # | Screen | What it does | Must for demo? |
|---|---|---|---|
| A1 | **Home** | "Hello Thinh", big *What should Co-host draw?* box + mic, next show with stat tiles (cards ready, library size, avg draw time), *Needs your attention* list | Nice |
| A2 | **Lots & cards** | Lot list (status: to review / approved / drawing / skipped) + report-style card per lot: **Notable** (facts with hotkey letters M/Y/S), **Evidence** (sources), **Card** (F13 SVG with highlight variants), Approve / Redraw / Edit request | **Yes** |
| A3 | **Live** | Run of show, on-stream preview, hotkey buttons (1 card · M/Y/S highlight · 0 hide · N next), **Ask Co-host** panel with **ready tray** (library = instant, F13 = drawing → ready → preview → show) | **Yes** |
| A4 | **Phone remote** | Big buttons for the same hotkeys, *hold to speak* live request, ready item | Yes (simple) |
| — | **Overlay** (`/overlay`) | Transparent page for OBS Browser source: current card + highlighted label + caption bar | **Yes** |
| — | Connect / Settings | Keys status, OBS connection, CSV upload | Minimal |

Mockups live on the Co-host design canvas (pages: *Mockups*, *Web app wireframes*, *App UI (tool style)*).

## 3. Architecture

```
            ┌──────────── laptop (node server.mjs) ────────────┐
CSV / list ─▶ lots ─▶ research (Tavily) ─▶ facts ─┐            │
            │                                    ▼            │
            │                 LLM writes F13 request (Claude) │
            │                                    ▼            │
            │                F13 Espresso ─▶ SVG ─▶ extract   │
            │                                labels, map facts│
            │                                    ▼            │
            │        data/ (shows, cards, library)  + job queue│
            │                    │ SSE                         │
            └────────┬───────────┼──────────────┬─────────────┘
                     ▼           ▼              ▼
              Console (/)   Overlay (/overlay)  Remote (/remote, phone)
                                 ▼
                         OBS Browser source ─▶ Whatnot stream
```

**One state object on the server** (`currentShow`, `currentLotId`, `onAir: {cardId, highlight}|null`, `jobs[]`) is the single source of truth. Console, overlay and remote only send commands (`POST /api/air`) and render what SSE tells them.

### Key decision: highlight in the browser, not in OBS

The overlay page renders the SVG and highlights a label live by finding its `<text>` element and drawing a yellow rounded rect behind it (`getBBox()`). That gives live highlights with **one** OBS source and no per-variant PNGs. **Fallback** (if anything breaks): export PNG variants and use OBS's own Show/Hide hotkeys.

### Data shapes

```js
Lot   { id, title, description, category, condition, priceFormat, notes }
Fact  { key: "M", title: "Mint mark J = Hamburg", why, sources: [{title, url}] }
Card  { id, lotId|null, kind: "diagram|map|chart|drawing|fact",
        request, svgPath, photoPath|null, labels: [string],
        factLabelMap: { M: "Mint mark J" }, status, approved, drawMs }
Job   { id, cardId, status: "queued|drawing|ready|failed", startedAt, error }
```

### API (server)

| Method | Path | Purpose |
|---|---|---|
| POST | `/api/shows/import` | CSV text or pasted list → lots |
| POST | `/api/lots/:id/prepare` | research → facts → F13 request → job |
| POST | `/api/cards/:id/approve` · `/redraw` | review actions |
| POST | `/api/ask` | live request: library match or new F13 job |
| POST | `/api/air` | `{cardId, highlight}` or `null` (hide) |
| POST | `/api/next` | next lot in run of show |
| GET | `/api/events` | SSE stream of state + jobs |
| GET | `/cards/:id.svg` | serve card SVG |

## 4. Build plan (phases, in order)

Times are targets from Sat ~20:00. Each phase has a **Done when** check — don't start the next phase until it passes.

### Phase 0 — Spike & measure (30 min) ⚠️ do this first
- Run the playground (`reference/espresso-playground`) with a fresh key.
- Draw 6 requests and **write down the seconds**: coin anatomy diagram, coin drawing with labels, map of German mints, bar chart, line chart, flowchart.
- Download the coin diagram SVG and check: are labels separate `<text>`? Is there a leader line per label? Do texts match what we asked for?
- Test image input once (likely refused).
- **Done when:** a table of real draw times + one saved SVG in `samples/`. This decides what is "live-safe".

### Phase 1 — Skeleton (45 min)
- `package.json`, `server.mjs` (Express, static `public/`, `.env`), `src/f13.mjs` (from playground), `src/store.mjs` (JSON files), SSE endpoint with a server-side state object.
- Three empty pages: `/`, `/overlay`, `/remote`, all connected to SSE and showing the state JSON.
- **Done when:** clicking a test button on `/` changes text on `/overlay` and `/remote` instantly.

### Phase 2 — The overlay works in OBS (1 h) ← the core of the demo
- `/overlay`: transparent background, card box top-right, caption bar bottom. Renders `onAir.cardId` SVG inline.
- `highlight(labelText)`: find the matching `<text>` (case-insensitive, trimmed), insert a yellow `rect` behind it via `getBBox()`, plus a soft pulse; caption bar shows the fact.
- Add `/overlay` as Browser source in OBS (1920×1080) on the laptop.
- **Done when:** with the sample SVG, pressing M in the console highlights "Mint mark" live in OBS.

### Phase 3 — Lots & cards prep (2 h)
- CSV/paste import → lots (be lenient with column names; keep the raw row).
- `src/research.mjs`: Tavily search per lot → LLM extracts 2–4 **facts** with sources, each with a hotkey letter (JSON schema output).
- `src/requestWriter.mjs`: LLM turns lot + facts into **one F13 request** (rules: say "labelled diagram of…", name each fact as a label, generic coin not a specific design).
- Job queue (max 2 F13 calls/sec, 300 s timeout, 1 retry on 502/504) → save SVG → extract labels → LLM maps fact keys **only to extracted labels**.
- Lots & cards screen: list + report card (Notable / Evidence / Card / Approve-Redraw-Edit).
- **Done when:** import 5 real lots, all cards drawn, each with ≥1 working highlight, approve them.

### — Sleep. Seriously. —

### Phase 4 — Live screen + remote (1.5 h)
- Live screen: run of show, preview (same renderer as overlay), hotkeys `1 M Y S 0 N` (keyboard when focused + buttons).
- Phone remote: big buttons, same commands. Show laptop IP + QR code in the console.
- **Done when:** phone on hotspot Wi-Fi switches cards in OBS without touching the laptop.

### Phase 5 — Ask Co-host (live requests) (1.5 h)
- `/api/ask`: LLM first checks `library.json` (titles + tags of approved cards) for a match → instant. Else writes an F13 request → job → ready tray.
- Ready tray: drawing (progress by elapsed time vs Phase-0 average) → ready → **preview** → show.
- Pre-build the library (10–15 cards): German mints map, grading scale, silver content chart, parts of a coin, how a coin is minted, Euro commemorative map…
- **Done when:** a typed request either shows instantly from the library or appears in the tray and goes on air after a tap.

### Phase 6 — Polish for the demo (1 h)
- Apply the tool-style UI (colours/type in `CLAUDE.md`).
- Voice input (stretch): browser Web Speech API on the remote, or Gradium for the side challenge.
- PNG export (stretch) as fallback; OBS WebSocket auto-setup (stretch).
- **Done when:** the demo script below runs 3× in a row without a hitch.

### Cut list if time runs short (cut from the top)
1. OBS WebSocket automation → manual Browser source is fine.
2. PNG export → overlay page only.
3. Voice → typed requests.
4. Home screen → open on Lots & cards.
5. Research → seller types the facts manually (keep the F13 + highlight magic).

## 5. Demo script (3 minutes)

1. **Problem (20 s):** "In a live coin auction the seller can't answer every question. New buyers don't know what a mint mark is, so they don't bid."
2. **Prep (40 s):** Lots & cards: show 5 lots imported, each with researched facts and an F13 card. Approve one.
3. **Live (60 s):** OBS + camera with a real coin. Card on stream. A "buyer" (judge) asks *what's the J?* → press **M** on the phone → mint mark lights up, caption "Mint mark J = struck in Hamburg".
4. **Ad hoc (40 s):** judge suggests something → type/say it → library hit shows instantly, or F13 draws it in the tray → tap to show.
5. **Close (20 s):** "Today coins. Tomorrow sneakers, watches, cards — one engine for any live show. F13 makes it precise; Co-host makes it live."

## 6. Risks & mitigations

| Risk | Mitigation |
|---|---|
| F13 slow live | Library first; pre-draw everything; tray + preview; only live-draw chart/map kinds if Phase 0 shows they're faster |
| Wrong labels / facts | Approval step; facts keep sources; highlight only on extracted labels |
| F13 key expires (48 h) | Renew Sunday morning; status shown in sidebar |
| Venue Wi-Fi | Phone hotspot for laptop + phone; all cards cached locally |
| OBS hiccup on stage | Pre-recorded 30-s backup video of the full flow |
| Whatnot ToS / employer | CSV only; no scraping; get internal OK before using the Seller API or pitching publicly |
| Exposed key | The F13 key was pasted in a chat — generate a fresh one before the demo |

## 7. Open questions to answer in Phase 0
- Real draw time per picture kind?
- Does the coin diagram keep labels as separate `<text>` with one text per label (needed for highlights)?
- Do German requests give German labels on diagrams (not only drawings)?
- Is image input really refused?
