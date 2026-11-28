# Espresso playground · coins

A tiny local app for trying the F13 Espresso API with coin and live-commerce examples.

## Run it

Needs Node 18 or newer (`node -v`). No `npm install` needed.

```bash
cd espresso-sandbox
ESPRESSO_API_KEY=your_key_here node server.mjs
```

Or put `ESPRESSO_API_KEY=your_key_here` in a file called `.env` next to `server.mjs` and just run `node server.mjs`.

Open http://localhost:3013

## What's in it

- 8 coin presets: anatomy of a coin, parts named in German, obverse vs reverse, price-history and auction-results charts (sample numbers, swap in real ones), a grading scale, the German euro mints on a map, and how a coin is minted.
- Toggles for `labels`, `photo` and `language`.
- **Live-show overlay:** previews the picture as an on-stream graphic next to a mock bid box.
- **Labels found:** lists every `<text>` label in the SVG, to check which pictures would work for Label Drop.
- History of everything you made this session, and Download SVG.

## Photo input (experimental)

Click the 📷 box, drag a photo onto it, or paste one with Ctrl/⌘+V. The photo is shrunk to max 1024 px and sent with your text in the standard OpenAI format (`image_url` part). Two presets use it: "Label my coin photo" and "Turn my photo into a show graphic". When it works, **Your photo vs. drawing** shows input and output side by side.

F13's API guide (27 Nov) says image parts are refused with a 400. If that's still true, the app tells you so in red and prints F13's exact reply in the terminal. Remove the photo to go back to text only.

## Notes

- Your key stays on your laptop: the browser talks to `server.mjs`, which talks to F13.
- Keys last 48 hours. If you get `invalid_api_key`, get a new one and restart.
- Drawings are the slowest; give them up to a few minutes. Limit is 2 requests per second.
- The chart figures in the presets are sample numbers, not real prices.
