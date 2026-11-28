# CLAUDE.md — Co-host

Instructions for Claude Code working in this repo. Read `PLAN.md` before writing code and follow its phases in order.

## What we are building

**Co-host** is an AI co-host for live-shopping sellers (first market: coin sellers on Whatnot, Germany).

1. **Before the show:** the seller imports their lots (CSV export from Whatnot, or a pasted list). For each lot, Co-host researches what is notable (mint mark, year, metal, rarity), writes a request for the **F13 Espresso API**, and gets back a clean, labelled **vector card (SVG)**. The seller reviews and approves each card.
2. **During the show:** the seller switches cards on stream with hotkeys or a phone remote, and can **highlight one feature** ("mint mark J") on cue. The stream picks the cards up through an **OBS Browser source**.
3. **Live requests:** the seller can type or say "show a map of the German mints". Co-host checks its card library first (instant) and otherwise asks F13 to draw it, then shows it after a one-tap preview.

Context: built at Big Berlin Hack (28–29 Nov 2026), F13 track ("most fun experience on top of F13's model"; judging = creativity 70 %, real problem 30 %). Live demos Sunday 15:30, opt-in deadline Sunday 14:00.

## Stack (keep it boring, no build step)

- **Node.js 20+** (the dev machine runs Node 25), ES modules (`.mjs` or `"type": "module"`).
- **Express** for the HTTP server. **Server-Sent Events (SSE)** to push state to the console, the overlay page and the phone remote.
- **Front-end:** plain HTML + vanilla JS + one CSS file per page in `public/`. No React, no bundler. Pages: `/` (console), `/overlay` (OBS Browser source), `/remote` (phone).
- **LLM:** Anthropic Claude via `@anthropic-ai/sdk` (model id in `.env`, default `claude-sonnet-5-5`). Keep the model call behind `src/llm.mjs` so Gemini can be swapped in.
- **Web research:** Tavily (`@tavily/core`) behind `src/research.mjs`.
- **F13:** plain `fetch` to the OpenAI-compatible endpoint (see below) behind `src/f13.mjs`.
- **SVG → PNG** (stretch, for the OBS-hotkey fallback): `@resvg/resvg-js`.
- **OBS control** (stretch): `obs-websocket-js` v5.
- **Storage:** JSON files under `data/` (`data/shows/<id>.json`, `data/cards/<cardId>.svg`, `data/library.json`). No database.

Starting point: `reference/espresso-playground/` contains a working minimal server + page that already calls F13 (with presets, label extraction, photo overlay). Reuse its `callEspresso()` logic.

## F13 Espresso API — facts that matter

- `POST https://ls-espresso-openai-yezmxbhcwq-ew.a.run.app/v1/chat/completions`, header `Authorization: Bearer $ESPRESSO_API_KEY`, body `{ "model": "espresso", "messages": [{ "role": "user", "content": "<request>" }] }`.
- Response: `choices[0].message.content` is **one complete SVG document** (no scripts, no external files). Labels are real `<text>` elements.
- Extra body fields: `labels: true` (name parts of a *drawing*), `language: "de"` (labels language, 55 codes), `photo: true` (also returns `generated_image.image.b64_json`, a 1024×1024 PNG photo in the same frame, **without labels**).
- **The words choose the kind of picture:** say "labelled diagram of…", "map of… with X marked", "bar chart of…: A 12, B 30", "flowchart of…". Otherwise you get a drawing.
- One picture per request, **no memory between requests**, text in only (image input is refused with 400 per the 27 Nov guide; test before relying on it).
- Limits: **2 requests/second** per user (429 → wait `Retry-After`), allow **up to 300 s** per request, turn off automatic retries. Drawings are the slowest.
- Errors: 401 key expired (keys last **48 h**), 422 `unsupported_request` (nothing drawable), 502/504 retry once.
- Browsers may not call it directly: **always call F13 from the server.**

## Rules

- **Secrets** live in `.env` (see `.env.example`). Never commit `.env`, never log keys, never send keys to the browser.
- **Facts on stream must be traceable.** Every researched fact stores its sources. The seller approves every card before it can go on air. Prices are only shown from the seller's own sales data, never from web guesses.
- **Highlighting is constrained:** the LLM may only choose among labels actually extracted from the SVG. If no label matches, it says so instead of inventing one.
- **Photo versions are illustrations.** Any card built on F13's `photo` must carry an "Illustration" badge so buyers don't mistake it for the actual item.
- **Live path must never block the show.** All F13 calls run as background jobs with status (`queued → drawing → ready → failed`), pushed over SSE. Nothing goes on air without the seller's tap.
- **Don't scrape Whatnot.** Use CSV import. The Whatnot Seller API (developer preview) is a later option and needs an internal OK first.
- Keep functions small and files under ~300 lines. Write a short JSDoc on every exported function.
- After each phase in `PLAN.md`, run the app and check the phase's "Done when" list before moving on.

## Commands

```bash
npm install
cp .env.example .env   # then fill in keys
npm run dev            # node --watch server.mjs → http://localhost:3013
```

Console: `http://localhost:3013/` · Overlay for OBS: `http://localhost:3013/overlay` · Phone remote: `http://<laptop-ip>:3013/remote`

## Design (from the mockups)

Tool-style UI: warm paper background `#F3F2EC`, sidebar `#E9E7DF`, borders `#D3D0C4`, ink `#1D1C18`, muted `#5F5D55`, primary violet `#6C55F5` (pressed edge `#4A36C9`), highlight yellow `#FFD23F`, live red `#D9363E`. Font IBM Plex Sans (+ IBM Plex Mono for keys/IDs). Buttons have a 3 px darker bottom edge. Screens: Home, Lots & cards, Live (with "Ask Co-host" panel and ready tray), Phone remote. Full screen list in `PLAN.md` §2.
