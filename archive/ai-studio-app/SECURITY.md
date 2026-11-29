# Security Policy & Architecture (Co-Host)

Co-Host is designed for adversarial live-stream chat environments where viewers can type arbitrary messages, upload custom SVGs, or attempt prompt injection and price tampering. Every security control below is enforced in code and verified by automated unit tests (`src/tests/cohostCore.test.ts`).

---

## 1. Secret Isolation (Zero Client-Side Keys)

- **Server-Only Secret Reading**: `GEMINI_API_KEY`, `TAVILY_API_KEY`, `GRADIUM_API_KEY`, `CLICKHOUSE_URL`, `CLICKHOUSE_USER`, `CLICKHOUSE_PASSWORD`, and `CLICKHOUSE_API_KEY` are read **exclusively** inside `src/server/*` via Node.js `process.env`.
- **Zero Exposure in Browser Bundles**: No secret or private `process.env` key is imported by client code (`src/components/*`, `src/services/*`).
- **Safe Logging (`src/utils/logger.ts`)**: `stripInlineData()` recursively redacts any object key containing `apikey`, `authorization`, `secret`, `password`, or `token` before writing info logs, and strips base64 `inlineData` / `data:` URLs.
- **No Secret UI**: The Settings modal never accepts or displays API keys; its Partner Status panel only reports boolean connectivity (`✓`/`✗`) from server-side harmless probes.

---

## 2. Untrusted SVG Sanitization (`src/services/svgSanitizer.ts`)

Every SVG—whether returned by F13 Espresso, fetched from `/api/cache`, or uploaded by a seller—passes through `sanitizeSvgString()` and `sanitizeSvgToElement()` before mounting in the DOM:
- Removes dangerous elements: `<script>`, `<foreignObject>`, `<iframe>`, `<object>`, `<embed>`, `<a>`, `<meta>`, `<link>`, `<base>`.
- Removes all inline event handler attributes (`on*` such as `onload`, `onclick`, `onerror`).
- Rejects `javascript:`, `vbscript:`, and `data:text/html` protocol URIs across all attributes.
- Rejects external `href` / `xlink:href` URLs while preserving safe internal `#fragment` references.
- Ensures a valid numeric `viewBox` attribute is present before scene-graph geometry extraction.

---

## 3. Chat Abuse & Prompt-Injection Defense (`src/services/chatSecurity.ts` + `/api/gemini/guard`)

1. **Input Normalization**: `cleanText()` strips ASCII control characters, collapses whitespace, caps viewer handles at 30 characters, and caps viewer messages at **300 characters**.
2. **Per-Viewer Rate Limiting**: `ViewerRateLimiter` enforces a **1 message per 3 seconds** cooldown per normalized viewer handle.
3. **Layer 1 — Deterministic Fast Guard (`quickGuard`)**: Immediately blocks known prompt-injection phrases (`ignore previous instructions`, `system prompt`, `jailbreak`), price-override attempts (`price is €1`, `make it free`), and external URLs (`http://`, `https://`, `www.`) before calling Gemini.
4. **Layer 2 — Structured Gemini Guard (`/api/gemini/guard`)**: Classifies every remaining message into `{ intent: "question" | "buy" | "chatter" | "attack", safe: boolean, reason: string }`.
5. **Fail-Closed Blocking**: Any `attack` or `safe: false` message is never answered, is displayed in a distinct red alert row in the Activity Log, and is recorded to ClickHouse with `kind: "blocked", blocked: 1`.

---

## 4. Zero `innerHTML` & Plain-Text Buy Links

- Viewer messages, handles, AI answers, source citations, and buy links are rendered strictly through React text bindings (`textContent` semantics).
- Product buy links triggered by `buy` intent are displayed as **plain text** in the answer card—never as clickable `<a>` elements inside the OBS overlay.

---

## 5. Grounded AI Output Validation (`src/services/responseValidators.ts`)

Gemini output is never trusted blindly:
- **Label Grounding (`validateAnswerAgainstScene`)**: Discards any `labelText` that does not match an exact label present in the deterministic SVG scene graph.
- **Source Grounding (`validateWebAnswerSource`)**: Discards any `sourceDomain` that does not match the hostname of an actual Tavily search result returned for that query.
- **Catalog Grounding (`validateRecognitionResult`)**: Auto Co-Host only switches products when Gemini returns an exact catalog product name with `confidence > 0.75` across **2 consecutive readings** (`AutoCohostStreakTracker`).

---

## 6. Analytics Schema Whitelisting & URL Validation

- **ClickHouse Ingestion (`src/server/clickhouseService.ts`)**: `cleanAnalyticsEvent()` strictly whitelists the 9 `cohost_events` columns, coerces `ts` and `blocked` (`0 | 1`), validates `kind` against a fixed 4-value enum, and length-caps all string fields. Static SQL templates are used—no user input is interpolated into SQL statements.
- **Server URL Validation (`validateServerBaseUrl`)**: Settings only accepts `http:` and `https:` URLs for the local Co-Host relay, blocking `javascript:`, `file:`, and `data:` schemes.

---

## 7. Automated Security Verification

Run the deterministic unit test suite to verify all security invariants:

```bash
npx tsx --test src/tests/cohostCore.test.ts
```

For Aikido continuous scanning, connect the public GitHub repository at [aikido.dev](https://www.aikido.dev) and verify zero hardcoded secrets, zero critical SAST findings, and clean dependency checks.
