# Co-Host Technical API & Data Contract Reference

This document details every server endpoint, external partner protocol, fallback rule, and JSON schema used by **Co-Host** for thorough technical and jury evaluation.

---

## 1. Express Server Routes (`server.ts`, Port 3000)

All routes below are served same-origin by the Co-Host Express server so secret credentials remain isolated in `process.env`.

### 1.1 Health Check
- **`GET /api/health`**
  - **Response `200 OK`**: `{ "ok": true, "app": "Co-Host" }`

---

### 1.2 Gemini AI Routes (`/api/gemini/*`)
Powered by `@google/genai` using `gemini-4-hydrogen` with `ThinkingLevel.LOW` and strict JSON `responseSchema`.

#### `POST /api/gemini/guard`
Classifies a sanitized viewer chat message for safety and shopping intent.
- **Request Body**:
  ```json
  { "viewer": "anna_b", "message": "Is there a laptop pocket?" }
  ```
- **Response `200 OK`**:
  ```json
  { "intent": "question", "safe": true, "reason": "Product feature question" }
  ```
- **Enums**: `intent ∈ { "question", "buy", "chatter", "attack" }`.

#### `POST /api/gemini/tool-route`
Uses `@google/genai` **Function Calling** (`tools: [{ functionDeclarations: [...] }]` in `src/server/f13ToolAgent.ts`) so Gemini can autonomously choose between calling **F13 Espresso** (`f13_draw_diagram`), highlighting a verified scene-graph part (`highlight_product_part`), or escalating to **Tavily** (`search_product_specs`).
- **Declared Tools**:
  1. `f13_draw_diagram({ request, labels, language, reason })` — triggered when a viewer asks for a new diagram, cutaway, zoom view, comparison chart, or re-labelled language view.
  2. `highlight_product_part({ labelText, answer, needsWebCheck })` — triggered for questions answered by seller facts; `labelText` is strictly validated against exact `scene.labels` via `parseF13ToolCall()`.
  3. `search_product_specs({ query, labelText?, fallbackAnswer })` — triggered when seller facts do not cover the asked spec.
- **Request Body**: Same as `POST /api/gemini/answer` (`productName`, `price`, `question`, `language`, `facts`, `scene`).
- **Response `200 OK`**:
  ```json
  {
    "action": "f13_draw",
    "toolName": "f13_draw_diagram",
    "toolArgs": {
      "request": "Detailed cutaway diagram of the padded 15-inch laptop pocket inside the Leather backpack",
      "labels": true,
      "language": "en",
      "reason": "Drawing a labelled cutaway of the padded laptop pocket with F13."
    },
    "f13Request": {
      "request": "Detailed cutaway diagram of the padded 15-inch laptop pocket inside the Leather backpack",
      "labels": true,
      "language": "en",
      "reason": "Drawing a labelled cutaway of the padded laptop pocket with F13."
    },
    "labelText": null,
    "answer": "Drawing a labelled cutaway of the padded laptop pocket with F13.",
    "needsWebCheck": false,
    "searchQuery": null
  }
  ```

#### `POST /api/gemini/answer`
Answers a viewer question using **only** the compact deterministic scene graph JSON (`sceneForAI`) and seller facts—never raw SVG.
- **Request Body**:
  ```json
  {
    "productName": "Leather backpack",
    "price": "€129",
    "question": "Is there a laptop pocket?",
    "language": "en",
    "facts": ["Fits a 15-inch laptop in the padded sleeve", "..."],
    "scene": {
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
  }
  ```
- **Response `200 OK`** (post-validated against `scene.labels`):
  ```json
  {
    "labelText": "Laptop pocket",
    "answer": "Yes, the padded laptop pocket comfortably fits up to a 15-inch laptop.",
    "needsWebCheck": false
  }
  ```

#### `POST /api/gemini/web-answer`
Synthesizes a concise answer (≤ 20 words) from Tavily web search snippets and verifies that `sourceDomain` belongs to an actual returned URL.
- **Request Body**:
  ```json
  {
    "productName": "Leather backpack",
    "question": "How heavy is a full-grain leather backpack?",
    "language": "en",
    "results": [{ "title": "...", "url": "https://example.com/guide", "content": "..." }]
  }
  ```
- **Response `200 OK`**:
  ```json
  {
    "answer": "A full-grain leather backpack typically weighs around 1.2 to 1.5 kg.",
    "sourceDomain": "example.com"
  }
  ```

#### `POST /api/gemini/audio-description`
Creates a synchronized 30-second, top-to-bottom accessible product tour for blind and low-vision viewers.
- **Request Body**: `{ "productName": "...", "price": "...", "language": "en", "facts": [...], "scene": { "labels": [...] } }`
- **Response `200 OK`** (validated and sorted top-to-bottom by `bbox.y`):
  ```json
  {
    "intro": "Here is the Leather backpack at €129, explored from top to bottom.",
    "steps": [
      { "labelText": "Top handle", "sentence": "At the top is a reinforced stitched leather carry handle." }
    ]
  }
  ```

#### `POST /api/gemini/recognize`
Identifies which catalog product the seller is holding in front of the webcam (`Auto Co-Host`).
- **Request Body**:
  ```json
  { "frameDataUrl": "data:image/jpeg;base64,...", "productNames": ["Leather backpack", "Wireless headphones", "Espresso machine"] }
  ```
- **Response `200 OK`**:
  ```json
  { "productName": "Leather backpack", "confidence": 0.92 }
  ```
- **Client Stability Rule**: `AutoCohostStreakTracker` switches the overlay only after **2 consecutive readings > 0.75** for the same product.

---

### 1.3 Partner Integration Routes (`/api/partners/*`)

#### `GET /api/partners/status`
Runs harmless live connectivity probes for Gemini (`ai.models.get`), Tavily (1-result probe), Gradium (cached `"Hi"` WAV probe), and ClickHouse (`SELECT 1 FORMAT JSON`). Never returns or logs secret values.
- **Response `200 OK`**:
  ```json
  {
    "gemini": { "ok": true, "mode": "gemini-4-hydrogen", "detail": "Connected (gemini-4-hydrogen)." },
    "tavily": { "ok": true, "mode": "server secret", "detail": "Connected (1 test result)." },
    "gradium": { "ok": true, "mode": "Gradium TTS", "detail": "Connected (48120 B WAV test clip)." },
    "clickhouse": { "ok": true, "mode": "ClickHouse Cloud", "detail": "Connected via HTTPS (SELECT 1 succeeded)." }
  }
  ```

#### `GET /api/partners/search?q=<query>`
Calls Tavily REST API (`POST https://api.tavily.com/search`) using `Authorization: Bearer <TAVILY_API_KEY>`, `max_results: 5`, `search_depth: "basic"`.
- **Response `200 OK`**: `{ "configured": true, "results": [{ "title": "...", "url": "...", "content": "..." }] }`
- **Fallback**: When `configured: false`, the client falls back to `<localServerUrl>/api/search`.

#### `POST /api/partners/event`
Sanitizes and whitelists the 9 `cohost_events` columns, then inserts via HTTPS Basic auth (`INSERT INTO cohost_events FORMAT JSONEachRow`) into ClickHouse Cloud (or the server's in-memory fallback buffer if `CLICKHOUSE_URL` is unset).
- **Request Body**:
  ```json
  {
    "product_id": "bag",
    "label_id": "L2",
    "label": "Laptop pocket",
    "kind": "question",
    "viewer": "anna_b",
    "language": "en",
    "blocked": false
  }
  ```
- **Response `200 OK`**: `{ "ok": true, "source": "clickhouse" | "memory" }`

#### `GET /api/partners/stats`
Queries ClickHouse Cloud (`SELECT product_id, label, count() AS n FROM cohost_events WHERE kind = 'question' GROUP BY product_id, label ORDER BY n DESC LIMIT 10 FORMAT JSON`) or aggregates from the server in-memory store.
- **Response `200 OK`**:
  ```json
  {
    "configured": true,
    "source": "clickhouse",
    "rows": [{ "product_id": "bag", "label": "Laptop pocket", "n": 4 }]
  }
  ```

#### `POST /api/partners/tts`
Calls Gradium's official REST TTS endpoint (`POST https://api.gradium.ai/api/speech/tts`, overridable via `GRADIUM_TTS_URL` to EU `https://eu.api.gradium.ai/api/speech/tts` or US `https://us.api.gradium.ai/api/speech/tts`) with `x-api-key: <GRADIUM_API_KEY>`, `voice_id` (default `YTpq7expH9539ERJ`, overridable via `GRADIUM_VOICE_ID` from `studio.gradium.ai` → **Voice Library**), `output_format: "wav"`, and `only_audio: true`.
- **Request Body**: `{ "text": "Yes, fits a 15-inch laptop.", "lang": "en" }`
- **Response `200 OK`**: Raw `audio/wav` binary stream.
- **Fallback**: Returns HTTP `501` when `GRADIUM_API_KEY` is unset or unreachable; `voiceService.ts` then tries `<localServerUrl>/api/tts` before falling back to `window.speechSynthesis`.

---

## 2. Local Laptop Relay Contract (`http://localhost:8013`, Editable in Settings)

| Endpoint | Purpose | Client Resilience |
|---|---|---|
| `POST /api/draw` | Calls **F13 Espresso** (`{ request, labels?, language?, image? }`) to generate labelled product SVGs or dashboard charts. | 300 s timeout, live elapsed-seconds progress timer, automatic retry on HTTP `502`/`504`/`429`, strict SVG sanitization before mount. |
| `GET /api/cache` | Lists cached F13 drawings (`[{ id, request, language, seconds }]`). | 25 s timeout. |
| `GET /api/cache/{id}` | Fetches a cached F13 SVG (`{ meta, response }`). | Sanitizes SVG before use. |
| `POST /api/state` | Syncs `{ visible, product, svg, highlight, card, askedBy, lang }` to OBS Browser Source (`/web/overlay.html`). | Non-blocking in standalone preview mode so UI never stalls if OBS relay is offline. |

---

## 3. Deterministic Scene Graph JSON Schema (`src/services/sceneGraphBuilder.ts`)

```ts
interface SceneLabel {
  id: string;          // e.g. "L0", "L1", "L2"
  text: string;        // Merged multi-line text, e.g. "Laptop pocket"
  bbox: { x: number; y: number; w: number; h: number }; // Percentages [0..100]
  anchor: { x: number; y: number };                     // Leader-line far-end target [0..100]
  viaLine: boolean;    // True when matched to a vector leader line
  lineCount: number;   // Number of merged <text> lines
  isTitle: boolean;    // Heuristic flag for large top heading labels
  isNumber: boolean;   // Pure numeric callouts (omitted from sceneForAI)
}
```
