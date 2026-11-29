# AGENTS.md: evaluating Co-host

This file is for AI agents and judges who want to run and check Co-host. What the project is and how it works are in [README.md](README.md).

## Rules

- Never commit `.env` or print any key. `.env` is git-ignored; `.env.example` lists the variable names.
- Don't run `npm audit fix --force` or upgrade `raw-body` in the main app: raw-body 4 breaks body-parser 2.4 (see [SECURITY.md](SECURITY.md)).

## 1. Check it without any keys (about 2 minutes)

The repository ships prebuilt demo shows and approved F13 cards in `data/`, so the whole live-show side works without a single API key.

```sh
npm install
npm test                # 10 unit + functional tests, no keys or network needed
npm run dev             # http://localhost:3013 when PORT is not set
```

With the server running:

| Check | Command | Expected |
|---|---|---|
| Partner status | `curl -s localhost:3013/api/health` | `keys` all `false` without a `.env` (that's fine) |
| Demo data | `curl -s localhost:3013/api/state` | 9 shows and 13 library cards |
| Put a card on air | `curl -s -X POST localhost:3013/api/air -H "content-type: application/json" -d "{\"cardId\":\"card_75707d6a\"}"` | `"ok":true` and the Elbphilharmonie coin card with 8 labels |
| Pages | open `/`, `/overlay?preview=1` and `/remote` | all load; the overlay shows the card that's on air |

In the console, pick a show from the show list, go to **Live**, press `Space` to show a card and `1`–`4` to zoom onto its facts.

## 2. Run the full pipeline (needs keys)

Preparing a new lot or drawing on request calls the partner APIs, so it needs your own keys:

```sh
cp .env.example .env    # then fill in ESPRESSO_API_KEY, GEMINI_API_KEY, TAVILY_API_KEY
npm run check:keys      # prints OK / FAIL per partner, never the keys
npm run dev
```

Then click **Load 5 Demo Products**, **Prepare** a lot, wait for the card, and **Approve** it.

| Variable | Needed for |
|---|---|
| `ESPRESSO_API_KEY` | drawing new cards (F13 keys expire after 48 h) |
| `GEMINI_API_KEY` | facts, F13 requests, label mapping, cue routing |
| `TAVILY_API_KEY` | research sources |
| `GRADIUM_API_KEY` | optional: voice cues |
| `CLICKHOUSE_URL`, `CLICKHOUSE_USER`, `CLICKHOUSE_PASSWORD` | optional: analytics (falls back to memory) |

If `GOOGLE_API_KEY` is set in the system environment, the Gemini SDK uses it instead of `GEMINI_API_KEY`.

## Where to look

| What | Where |
|---|---|
| Server, routes, state, SSE | `server.mjs` |
| Partner integrations | `src/f13.mjs`, `src/llm.mjs`, `src/requestWriter.mjs`, `src/research.mjs`, `src/gradium.mjs`, `src/clickhouse.mjs` |
| SVG sanitising and the remote key | `src/security.mjs`, `public/svg-stage.js` |
| Overlay zoom, assemble, wipe, flaws | `public/svg-stage.js` |
| Tests | `tests/unit.test.mjs`, `tests/functional.test.mjs` |
| Security scan and fixes | `SECURITY.md`, `docs/screenshots/07-aikido-dashboard.png` |
