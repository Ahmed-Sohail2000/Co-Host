/**
 * Local Co-Host Server API Client (F13, OBS Overlay State, Tavily, ClickHouse, Gradium)
 *
 * Feature Overview:
 * Communicates with the seller's local Python server (configurable in Settings,
 * default `http://localhost:8013`) that holds all partner keys (F13 Espresso,
 * Tavily, ClickHouse, Gradium) and relays live state to the OBS Browser Source.
 * - `drawWithF13`: POST `/api/draw` with 300-second timeout, live elapsed
 *   seconds callback, one retry on HTTP 502/504, and 1.2s retry on HTTP 429.
 * - `listCachedDrawings` / `getCachedDrawing`: GET `/api/cache` and `/api/cache/{id}`.
 * - `pushOverlayState`: POST `/api/state` to show, hide, highlight parts, or
 *   display answer cards on the OBS overlay.
 * - `searchTavily`: GET `/api/search?q=...` for real-time web fact-checking.
 * - `postAnalyticsEvent` / `fetchStats`: POST `/api/event` and GET `/api/stats`
 *   for ClickHouse streaming analytics.
 * - `fetchGradiumAudio`: POST `/api/tts` returning audio bytes if configured.
 *
 * Use Cases:
 * - Keeping F13, Tavily, ClickHouse, and Gradium keys strictly on the local server.
 * - Handling slow F13 drawing requests cleanly with progress feedback and retries.
 */

import { APP_CONFIG } from '../config/appConfig';
import type {
  AnalyticsEventPayload,
  CacheDetailResponse,
  CacheListItem,
  OverlayStatePayload,
  StatsRow,
  SupportedLang,
  TavilySearchResult,
} from '../types/cohost';
import { logFunctionCall } from '../utils/logger';
import { sanitizeSvgString } from './svgSanitizer';

/**
 * Helper to fetch with an explicit AbortController timeout.
 *
 * @param url - Target request URL.
 * @param init - Standard RequestInit options.
 * @param timeoutMs - Maximum wait time before aborting.
 * @returns Fetch Response.
 */
async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number
): Promise<Response> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    window.clearTimeout(timer);
  }
}

/**
 * Ping the local Co-Host server (`GET /api/state`) to verify connectivity.
 *
 * @param baseUrl - Normalized local server base URL.
 * @returns Reachability result and current overlay state version.
 */
export async function checkServerConnection(
  baseUrl: string
): Promise<{ reachable: boolean; version?: number; error?: string }> {
  logFunctionCall('checkServerConnection', { baseUrl });
  try {
    const res = await fetchWithTimeout(`${baseUrl}/api/state`, { method: 'GET' }, 5000);
    if (!res.ok) {
      return { reachable: false, error: `HTTP ${res.status}` };
    }
    const json = (await res.json()) as { v?: number };
    return { reachable: true, version: json.v ?? 0 };
  } catch (error) {
    return {
      reachable: false,
      error: error instanceof Error ? error.message : 'Unable to reach local server',
    };
  }
}

/**
 * Request an F13 Espresso SVG drawing (product overlay from photo, or dashboard
 * bar chart from text) via the local server's `POST /api/draw`.
 * Supports up to 300s timeout, retries once on 502/504 or 429, and sanitizes
 * the returned SVG before returning.
 *
 * @param baseUrl - Normalized local server base URL.
 * @param payload - F13 request fields (`request`, `labels`, `language`, optional `image`).
 * @param onTickSeconds - Optional callback invoked every second with elapsed time.
 * @returns Sanitized SVG string and generation metadata.
 */
export async function drawWithF13(
  baseUrl: string,
  payload: {
    request: string;
    labels?: boolean;
    language?: SupportedLang;
    image?: string;
  },
  onTickSeconds?: (elapsedSec: number) => void
): Promise<{ svg: string; seconds: number; cacheId?: string }> {
  logFunctionCall('drawWithF13', {
    baseUrl,
    request: payload.request,
    labels: payload.labels,
    language: payload.language,
    hasImage: Boolean(payload.image),
  });

  const startedAt = Date.now();
  const tickTimer = onTickSeconds
    ? window.setInterval(() => {
        onTickSeconds(Math.max(1, Math.round((Date.now() - startedAt) / 1000)));
      }, 500)
    : null;

  const maxAttempts = 1 + APP_CONFIG.localServer.maxDrawRetries;

  try {
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      try {
        const res = await fetchWithTimeout(
          `${baseUrl}/api/draw`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              ...payload,
              prompt: payload.request,
            }),
          },
          APP_CONFIG.localServer.drawTimeoutMs
        );

        const body = (await res.json().catch(() => ({}))) as {
          id?: string;
          svg?: string;
          choices?: Array<{ message?: { content?: string } }>;
          _seconds?: number;
          _id?: string;
          error?: { code?: string; message?: string };
        };

        if (res.ok) {
          const rawSvg = body.svg || body.choices?.[0]?.message?.content;
          if (!rawSvg) {
            throw new Error('F13 returned a response without SVG content.');
          }
          const safeSvg = sanitizeSvgString(rawSvg);
          return {
            svg: safeSvg,
            seconds: body._seconds ?? Number(((Date.now() - startedAt) / 1000).toFixed(1)),
            cacheId: body.id || body._id,
          };
        }

        const shouldRetry =
          attempt < maxAttempts &&
          (APP_CONFIG.localServer.retryOnStatus.includes(res.status) ||
            res.status === APP_CONFIG.localServer.rateLimitStatus);

        if (shouldRetry) {
          await new Promise((resolve) =>
            window.setTimeout(resolve, APP_CONFIG.localServer.retryDelayMs)
          );
          continue;
        }

        throw new Error(body.error?.message || `F13 proxy returned HTTP ${res.status}`);
      } catch (err) {
        if (attempt < maxAttempts && err instanceof DOMException && err.name === 'AbortError') {
          continue;
        }
        throw err;
      }
    }
    throw new Error('F13 drawing failed after retry.');
  } finally {
    if (tickTimer !== null) {
      window.clearInterval(tickTimer);
    }
  }
}

/**
 * List previously saved F13 drawings cached on the local server (`GET /api/cache`).
 *
 * @param baseUrl - Normalized local server base URL.
 * @returns Array of cached drawing metadata items.
 */
export async function listCachedDrawings(baseUrl: string): Promise<CacheListItem[]> {
  logFunctionCall('listCachedDrawings', { baseUrl });
  const res = await fetchWithTimeout(
    `${baseUrl}/api/cache`,
    { method: 'GET' },
    APP_CONFIG.localServer.standardTimeoutMs
  );
  if (!res.ok) {
    throw new Error(`Cache list failed (HTTP ${res.status})`);
  }
  const data = await res.json();
  return Array.isArray(data) ? (data as CacheListItem[]) : [];
}

/**
 * Fetch a single cached F13 drawing by ID (`GET /api/cache/{id}`) and sanitize
 * its SVG markup.
 *
 * @param baseUrl - Normalized local server base URL.
 * @param cacheId - Cached drawing identifier.
 * @returns Sanitized SVG markup and entry metadata.
 */
export async function getCachedDrawing(
  baseUrl: string,
  cacheId: string
): Promise<{ svg: string; meta: CacheListItem }> {
  logFunctionCall('getCachedDrawing', { baseUrl, cacheId });
  const encodedId = encodeURIComponent(cacheId);
  const res = await fetchWithTimeout(
    `${baseUrl}/api/cache/${encodedId}`,
    { method: 'GET' },
    APP_CONFIG.localServer.standardTimeoutMs
  );
  if (!res.ok) {
    throw new Error(`Cached drawing fetch failed (HTTP ${res.status})`);
  }
  const data = (await res.json()) as CacheDetailResponse;
  const rawSvg = data.response?.choices?.[0]?.message?.content;
  if (!rawSvg) {
    throw new Error('Cached entry did not contain SVG content.');
  }
  return {
    svg: sanitizeSvgString(rawSvg),
    meta: data.meta,
  };
}

let lastStatePushAt = 0;
let pendingStateTimer: ReturnType<typeof setTimeout> | null = null;

/**
 * Push live overlay state to the local server (`POST /api/state`) so OBS
 * Browser Source (`overlay.html`) shows/hides the product, rings a part, or
 * displays an answer card. Debounced to at most 5 POSTs per second (200 ms).
 *
 * @param baseUrl - Normalized local server base URL.
 * @param state - Complete `OverlayStatePayload` including `svgId`, `chat`, and `layout`.
 * @returns Updated version number from the server.
 */
export async function pushOverlayState(
  baseUrl: string,
  state: OverlayStatePayload,
  mirrorLocal = false
): Promise<{ v: number }> {
  logFunctionCall('pushOverlayState', {
    baseUrl,
    mirrorLocal,
    visible: state.visible,
    product: state.product.name,
    svgId: state.svgId ?? null,
    highlight: state.highlight,
    hasCard: Boolean(state.card?.text),
    layout: state.layout ?? 'vertical',
    lang: state.lang,
  });

  const now = Date.now();
  const minInterval = APP_CONFIG.localServer.stateMinIntervalMs;
  const waitMs = Math.max(0, lastStatePushAt + minInterval - now);

  if (waitMs > 0) {
    if (pendingStateTimer) {
      clearTimeout(pendingStateTimer);
    }
    await new Promise<void>((resolve) => {
      pendingStateTimer = setTimeout(() => {
        pendingStateTimer = null;
        resolve();
      }, waitMs);
    });
  }
  lastStatePushAt = Date.now();

  // Always push to Co-Host's built-in OBS Browser Source relay (/api/obs/state -> /obs/overlay).
  let builtInVersion = 0;
  try {
    const builtInRes = await fetchWithTimeout(
      '/api/obs/state',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(state),
      },
      6000
    );
    if (builtInRes.ok) {
      const builtInJson = (await builtInRes.json()) as { v?: number };
      builtInVersion = builtInJson.v ?? 1;
    }
  } catch {
    // Non-fatal if same-origin relay is briefly unavailable.
  }

  if (!mirrorLocal) {
    return { v: builtInVersion || 1 };
  }

  // Mirror to the optional external local server (:8013) only when connected.
  try {
    const res = await fetchWithTimeout(
      `${baseUrl}/api/state`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(state),
      },
      4500
    );
    if (res.ok) {
      return (await res.json()) as { v: number };
    }
  } catch {
    if (builtInVersion > 0) {
      return { v: builtInVersion };
    }
  }

  if (builtInVersion > 0) {
    return { v: builtInVersion };
  }
  throw new Error('Could not sync overlay state to built-in OBS relay or local server.');
}

/**
 * Query Tavily web search via the local server (`GET /api/search?q=...`).
 *
 * @param baseUrl - Normalized local server base URL.
 * @param query - Product + viewer question search string.
 * @returns Array of Tavily search results and mock flag if local key is unset.
 */
export async function searchTavily(
  baseUrl: string,
  query: string
): Promise<{ results: TavilySearchResult[]; mock?: boolean }> {
  logFunctionCall('searchTavily', { baseUrl, query });
  const res = await fetchWithTimeout(
    `${baseUrl}/api/search?q=${encodeURIComponent(query)}`,
    { method: 'GET' },
    APP_CONFIG.localServer.standardTimeoutMs
  );
  if (!res.ok) {
    throw new Error(`Tavily search failed (HTTP ${res.status})`);
  }
  const data = (await res.json()) as { results?: TavilySearchResult[]; mock?: boolean };
  return {
    results: Array.isArray(data.results) ? data.results : [],
    mock: data.mock,
  };
}

/**
 * Record an analytics event (`question`, `highlight`, `blocked`, or
 * `audio_description`) into ClickHouse via `POST /api/event`.
 *
 * @param baseUrl - Normalized local server base URL.
 * @param event - Structured analytics event payload.
 */
export async function postAnalyticsEvent(
  baseUrl: string,
  event: AnalyticsEventPayload
): Promise<boolean> {
  logFunctionCall('postAnalyticsEvent', {
    baseUrl,
    kind: event.kind,
    product_id: event.product_id,
    label: event.label ?? '',
    blocked: Boolean(event.blocked),
  });
  try {
    const res = await fetchWithTimeout(
      `${baseUrl}/api/event`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ts: Date.now(),
          session: APP_CONFIG.localServer.sessionName,
          ...event,
        }),
      },
      8000
    );
    return res.ok;
  } catch {
    return false;
  }
}

/**
 * Fetch top asked-about parts from ClickHouse (`GET /api/stats`).
 *
 * @param baseUrl - Normalized local server base URL.
 * @returns Array of `{ product_id, label, n }` rows.
 */
export async function fetchStats(baseUrl: string): Promise<StatsRow[]> {
  logFunctionCall('fetchStats', { baseUrl });
  const res = await fetchWithTimeout(`${baseUrl}/api/stats`, { method: 'GET' }, 8000);
  if (!res.ok) {
    throw new Error(`Stats fetch failed (HTTP ${res.status})`);
  }
  const data = (await res.json()) as StatsRow[] | { top?: StatsRow[] };
  const rows = Array.isArray(data) ? data : Array.isArray(data?.top) ? data.top : [];
  return rows.map((row) => ({
    product_id: String(row.product_id ?? ''),
    label: String(row.label ?? ''),
    n: Number(row.n ?? 0),
  }));
}

/**
 * Request Gradium synthesized audio bytes from the local server (`POST /api/tts`).
 * Returns `null` when Gradium is not configured (e.g. HTTP 501) or unreachable
 * so the voice service falls back cleanly to browser `speechSynthesis`.
 *
 * @param baseUrl - Normalized local server base URL.
 * @param text - Spoken sentence text.
 * @param lang - Language code.
 * @returns Audio Blob or `null` if unavailable.
 */
export async function fetchGradiumAudio(
  baseUrl: string,
  text: string,
  lang: SupportedLang
): Promise<Blob | null> {
  logFunctionCall('fetchGradiumAudio', { baseUrl, textLength: text.length, lang });
  try {
    const res = await fetchWithTimeout(
      `${baseUrl}/api/tts`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, lang }),
      },
      12_000
    );
    const contentType = res.headers.get('content-type') || '';
    if (res.ok && contentType.startsWith('audio/')) {
      return await res.blob();
    }
    return null;
  } catch {
    return null;
  }
}
