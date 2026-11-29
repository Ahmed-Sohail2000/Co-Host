/**
 * Unified F13 Espresso Browser Client & Fallback Bar Chart (`src/services/f13Client.ts`)
 *
 * Feature Overview:
 * Single browser-side gateway for every F13 Espresso drawing request in Co-Host
 * Studio so the browser NEVER calls F13 directly and never fails blindly with
 * `TypeError: Failed to fetch` against an unreachable localhost port.
 * - Routes all product drawings, Say-It-See-It sketches, and Dashboard bar charts
 *   through the same-origin Express proxy (`POST /api/partners/f13/draw`), and
 *   only tries a seller's configured local proxy URL when reachable.
 * - Implements explicit retry rules from `src/config.ts`:
 *   - HTTP 429: wait `1000 ms` and retry once.
 *   - HTTP 502 / 504: retry once.
 *   - HTTP 422: ask Gemini to rephrase once (handled server-side or via `/api/gemini/curate-f13`).
 * - Provides `testF13Connection()` for the Settings `"Test F13"` button returning
 *   exact HTTP status code and actionable message.
 * - Provides `buildLocalBarChartSvg(rows)` so Dashboard `"F13 Chart"` always
 *   renders a crisp local SVG bar chart clearly labelled `"Local chart (F13 unavailable)"`
 *   if F13 cannot be reached after retries.
 *
 * Live Show Use Cases:
 * - Redrawing products with `photo: true` and `labels: true` in 55 languages.
 * - Generating a labelled bar chart of the most-asked product parts on Dashboard.
 * - Testing F13 proxy connectivity from Settings before going live.
 *
 * Inputs / Outputs:
 * - `drawWithF13Client(proxyUrl, options, onTickSeconds)` -> sanitized `F13DrawResponse`.
 * - `drawPartsBarChartWithF13(proxyUrl, rows, onTickSeconds)` -> `F13DrawResponse`
 *   (or deterministic local chart fallback with `source: 'local-fallback'`).
 * - `testF13Connection(proxyUrl)` -> `{ ok, httpStatus, source, detail }`.
 * - `buildLocalBarChartSvg(rows)` -> clean SVG markup string.
 *
 * Partners Used:
 * - F13 Espresso (primary vector + photo generation).
 * - Gemini (422 prompt rephrasing).
 */

import { APP_CONFIG } from '../config.ts';
import { logFunctionCall } from '../logger.ts';
import type { F13DrawOptions, F13DrawResponse, StatsRow } from '../types/cohost';
import { sanitizeSvgString } from './svgSanitizer.ts';

export interface F13TestResult {
  ok: boolean;
  httpStatus: number;
  source: 'server-proxy' | 'local-proxy' | 'unavailable';
  detail: string;
}

/**
 * Delay helper for deterministic 429 / 502 retry backoff.
 *
 * @param ms - Milliseconds to pause.
 */
function waitMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Escape text safely for SVG `<text>` elements without HTML entities or injection.
 *
 * @param value - Untrusted label text.
 * @returns XML-escaped string.
 */
function escapeXml(value: string): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Format the exact F13 bar chart prompt requested for the Dashboard top-asked parts.
 *
 * @param rows - Ranked `StatsRow[]` of most-asked product parts.
 * @returns Descriptive prompt string suitable for F13 Espresso with `labels: true`.
 */
export function formatPartsChartPrompt(rows: StatsRow[]): string {
  const top = rows.slice(0, APP_CONFIG.dashboard.maxChartBars);
  const summary = top.map((r) => `${r.label || r.product_id} ${r.n}`).join(', ');
  return `a bar chart of the most asked product parts: ${summary}`;
}

/**
 * Build a crisp, deterministic local SVG bar chart clearly labelled
 * `"Local chart (F13 unavailable)"` so the Dashboard never breaks even when
 * F13 Espresso is offline or unconfigured.
 *
 * @param rows - Ranked `StatsRow[]` from ClickHouse or memory buffer.
 * @returns Sanitized SVG markup string.
 */
export function buildLocalBarChartSvg(rows: StatsRow[]): string {
  logFunctionCall('f13Client.buildLocalBarChartSvg', { count: rows.length });
  const top = rows.slice(0, APP_CONFIG.dashboard.maxChartBars);
  const maxVal = Math.max(1, ...top.map((r) => r.n));
  const width = 760;
  const rowH = 44;
  const topPad = 72;
  const bottomPad = 42;
  const height = Math.max(260, topPad + top.length * rowH + bottomPad);
  const labelX = 24;
  const barStartX = 230;
  const maxBarW = 450;

  const barsSvg = top
    .map((row, idx) => {
      const y = topPad + idx * rowH;
      const barW = Math.max(14, Math.round((row.n / maxVal) * maxBarW));
      const label = escapeXml((row.label || row.product_id || 'Part').slice(0, 26));
      const fill = idx === 0 ? '#14B8A6' : idx === 1 ? '#2DD4BF' : '#38BDF8';
      return [
        `<text x="${labelX}" y="${y + 21}" fill="#0F172A" font-family="Inter, system-ui, sans-serif" font-size="14" font-weight="600">${label}</text>`,
        `<rect x="${barStartX}" y="${y + 4}" width="${maxBarW}" height="24" rx="6" fill="#F1F5F9" />`,
        `<rect x="${barStartX}" y="${y + 4}" width="${barW}" height="24" rx="6" fill="${fill}" />`,
        `<text x="${barStartX + barW + 10}" y="${y + 21}" fill="#0F172A" font-family="JetBrains Mono, monospace" font-size="13" font-weight="700">${row.n}</text>`,
      ].join('');
    })
    .join('');

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">`,
    `<rect x="0" y="0" width="${width}" height="${height}" rx="12" fill="#FFFFFF" />`,
    `<text x="24" y="34" fill="#0F172A" font-family="Inter, system-ui, sans-serif" font-size="18" font-weight="700">Most Asked Product Parts</text>`,
    `<text x="24" y="54" fill="#64748B" font-family="JetBrains Mono, monospace" font-size="11" font-weight="600">Local chart (F13 unavailable)</text>`,
    barsSvg,
    `<line x1="${barStartX}" y1="${topPad - 8}" x2="${barStartX}" y2="${height - bottomPad + 8}" stroke="#CBD5E1" stroke-width="1.5" />`,
    `</svg>`,
  ].join('');
}

/**
 * Determine whether a seller-configured proxy URL is safe and reasonable to try
 * from the current browser origin (skips loopback URLs when hosted on a remote HTTPS preview).
 *
 * @param proxyUrl - Configured local proxy base URL from Settings.
 * @returns Normalized URL string or `null` if it should not be called directly.
 */
function resolveReachableCustomProxy(proxyUrl?: string): string | null {
  const cleaned = (proxyUrl || '').trim().replace(/\/+$/, '');
  if (!cleaned) return null;
  try {
    const parsed = new URL(cleaned);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    const isLoopback =
      parsed.hostname === 'localhost' ||
      parsed.hostname === '127.0.0.1' ||
      parsed.hostname === '::1';
    if (typeof window !== 'undefined') {
      const pageHost = window.location.hostname;
      const pageIsLocal =
        pageHost === 'localhost' || pageHost === '127.0.0.1' || pageHost === '::1';
      // Avoid noisy browser mixed-content / CORS "Failed to fetch" when hosted remotely.
      if (isLoopback && !pageIsLocal) {
        return null;
      }
      // Never call our own origin as an external proxy — /api/partners/f13/draw already handles it.
      if (parsed.origin === window.location.origin) {
        return null;
      }
    }
    return cleaned;
  } catch {
    return null;
  }
}

/**
 * Perform a single POST request with timeout and JSON parsing.
 *
 * @param url - Endpoint URL.
 * @param body - Serializable payload.
 * @param timeoutMs - Timeout in milliseconds.
 * @returns HTTP status, parsed JSON data, and raw error string if any.
 */
async function postJsonWithTimeout(
  url: string,
  body: Record<string, unknown>,
  timeoutMs: number
): Promise<{ ok: boolean; status: number; data: Record<string, unknown>; networkError?: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    return { ok: res.ok, status: res.status, data };
  } catch (err) {
    const msg =
      err instanceof DOMException && err.name === 'AbortError'
        ? `Timed out after ${Math.round(timeoutMs / 1000)}s`
        : err instanceof Error
          ? err.message
          : 'Network error';
    return { ok: false, status: 0, data: {}, networkError: msg };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Execute an F13 draw request through Co-Host's same-origin proxy
 * (`POST /api/partners/f13/draw`) with explicit retry handling:
 * - `429`: wait 1s and retry once
 * - `502` / `504`: retry once
 * - `422`: rephrase once via `/api/gemini/curate-f13`
 * Falls back to a reachable custom local proxy URL only when `ESPRESSO_API_KEY`
 * is unconfigured on the server.
 *
 * @param proxyBaseUrl - Seller-configured proxy URL from Settings.
 * @param options - F13 draw options (`request`, `labels`, `language`, `photo`, `imageDataUrl`).
 * @param onTickSeconds - Optional elapsed-seconds callback.
 * @returns Sanitized `F13DrawResponse`.
 */
export async function drawWithF13Client(
  proxyBaseUrl: string,
  options: F13DrawOptions,
  onTickSeconds?: (elapsedSec: number) => void
): Promise<F13DrawResponse> {
  logFunctionCall('f13Client.drawWithF13Client', {
    language: options.language ?? 'en',
    labels: options.labels !== false,
    photo: options.photo !== false,
    hasImage: Boolean(options.imageDataUrl),
    kind: options.kind ?? 'drawing',
  });

  const startedAt = Date.now();
  const tickTimer =
    onTickSeconds && typeof window !== 'undefined'
      ? window.setInterval(() => {
          onTickSeconds(Math.max(1, Math.round((Date.now() - startedAt) / 1000)));
        }, 500)
      : null;

  try {
    let activeRequest = options.request;
    let rephrasedOnce = false;
    let retriedOnce = false;
    let lastError = 'F13 Espresso request failed.';

    for (let attempt = 0; attempt < 3; attempt += 1) {
      const payload = {
        request: activeRequest,
        labels: options.labels !== false,
        language: options.language || APP_CONFIG.f13Espresso.defaultLanguage,
        photo: options.photo !== false,
        imageDataUrl: options.imageDataUrl,
        kind: options.kind ?? 'drawing',
      };

      const res = await postJsonWithTimeout(
        '/api/partners/f13/draw',
        payload,
        APP_CONFIG.f13Espresso.timeoutMs
      );

      if (res.ok && typeof res.data.svg === 'string' && res.data.svg.includes('<svg')) {
        return {
          svg: sanitizeSvgString(res.data.svg),
          photoDataUrl:
            typeof res.data.photoDataUrl === 'string' ? res.data.photoDataUrl : null,
          photoWidth: typeof res.data.photoWidth === 'number' ? res.data.photoWidth : null,
          photoHeight: typeof res.data.photoHeight === 'number' ? res.data.photoHeight : null,
          seconds:
            typeof res.data.seconds === 'number'
              ? res.data.seconds
              : Number(((Date.now() - startedAt) / 1000).toFixed(1)),
          source: 'f13-cloud',
          language: String(res.data.language || payload.language),
        };
      }

      if (res.status === APP_CONFIG.f13Espresso.rateLimitStatus && !retriedOnce) {
        retriedOnce = true;
        await waitMs(APP_CONFIG.f13Espresso.rateLimitWaitMs);
        continue;
      }

      if (APP_CONFIG.f13Espresso.retryOnStatus.includes(res.status) && !retriedOnce) {
        retriedOnce = true;
        await waitMs(600);
        continue;
      }

      if (res.status === 422 && !rephrasedOnce) {
        rephrasedOnce = true;
        const curated = await postJsonWithTimeout(
          '/api/gemini/curate-f13',
          {
            productName: activeRequest.slice(0, 80),
            idea: `Rephrase clearly as a visually drawable labelled illustration: ${activeRequest}`,
            facts: [],
            language: payload.language,
            kind: options.kind ?? 'diagram',
            photo: payload.photo,
          },
          20_000
        );
        if (curated.ok && typeof curated.data.prompt === 'string' && curated.data.prompt.trim()) {
          activeRequest = curated.data.prompt.trim();
          continue;
        }
      }

      lastError =
        res.networkError ||
        (typeof res.data.error === 'string' ? res.data.error : '') ||
        `F13 server returned HTTP ${res.status || 'network error'}`;

      // If server reports ESPRESSO_API_KEY unconfigured (503), try custom reachable proxy once.
      if (res.status === 503 && res.data.configured === false) {
        const customProxy = resolveReachableCustomProxy(proxyBaseUrl);
        if (customProxy) {
          const proxyRes = await postJsonWithTimeout(
            `${customProxy}/api/draw`,
            {
              request: activeRequest,
              labels: options.labels !== false,
              language: payload.language,
              image: options.imageDataUrl,
            },
            APP_CONFIG.localServer.drawTimeoutMs
          );
          if (
            proxyRes.ok &&
            typeof proxyRes.data.svg === 'string' &&
            proxyRes.data.svg.includes('<svg')
          ) {
            return {
              svg: sanitizeSvgString(proxyRes.data.svg),
              photoDataUrl: null,
              seconds:
                typeof proxyRes.data.seconds === 'number'
                  ? proxyRes.data.seconds
                  : Number(((Date.now() - startedAt) / 1000).toFixed(1)),
              source: 'local-server',
              language: payload.language,
              cacheId: typeof proxyRes.data.id === 'string' ? proxyRes.data.id : undefined,
            };
          }
          lastError =
            proxyRes.networkError ||
            (typeof proxyRes.data.error === 'string'
              ? proxyRes.data.error
              : `Local F13 proxy returned HTTP ${proxyRes.status}`);
        } else {
          lastError =
            'F13 unavailable (HTTP 503): ESPRESSO_API_KEY is not configured on the server.';
        }
      }
      break;
    }

    throw new Error(lastError);
  } finally {
    if (tickTimer !== null && typeof window !== 'undefined') {
      window.clearInterval(tickTimer);
    }
  }
}

/**
 * Draw the Dashboard top-asked parts bar chart via F13 Espresso (`labels: true`,
 * `photo: false`). If F13 fails after retries, returns a clean deterministic local
 * SVG bar chart clearly labelled `"Local chart (F13 unavailable)"` alongside the
 * exact `fallbackReason` error.
 *
 * @param proxyBaseUrl - Configured F13 proxy URL from Settings.
 * @param rows - Ranked `StatsRow[]` to plot.
 * @param onTickSeconds - Optional elapsed-seconds timer callback.
 * @returns `F13DrawResponse` (either live F13 SVG or `'local-fallback'` SVG).
 */
export async function drawPartsBarChartWithF13(
  proxyBaseUrl: string,
  rows: StatsRow[],
  onTickSeconds?: (elapsedSec: number) => void
): Promise<F13DrawResponse> {
  const prompt = formatPartsChartPrompt(rows);
  logFunctionCall('f13Client.drawPartsBarChartWithF13', {
    barCount: Math.min(rows.length, APP_CONFIG.dashboard.maxChartBars),
  });

  try {
    return await drawWithF13Client(
      proxyBaseUrl,
      {
        request: prompt,
        labels: true,
        language: 'en',
        photo: false,
        kind: 'chart',
      },
      onTickSeconds
    );
  } catch (err) {
    const reason = err instanceof Error ? err.message : 'F13 chart request failed.';
    return {
      svg: sanitizeSvgString(buildLocalBarChartSvg(rows)),
      photoDataUrl: null,
      seconds: 0.1,
      source: 'local-fallback',
      language: 'en',
      fallbackReason: reason,
    };
  }
}

/**
 * Probe F13 connectivity via `GET /api/partners/f13/test` (and reachable custom
 * proxy if unconfigured) for the Settings `"Test F13"` diagnostic button.
 *
 * @param proxyBaseUrl - Seller-configured proxy URL from Settings.
 * @returns Exact HTTP status, source, and human-readable diagnostic message.
 */
export async function testF13Connection(proxyBaseUrl: string): Promise<F13TestResult> {
  logFunctionCall('f13Client.testF13Connection', { hasCustomProxy: Boolean(proxyBaseUrl) });
  try {
    const res = await fetch('/api/partners/f13/test', { method: 'GET' });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      httpStatus?: number;
      detail?: string;
      configured?: boolean;
    };
    if (data.ok) {
      return {
        ok: true,
        httpStatus: data.httpStatus ?? res.status,
        source: 'server-proxy',
        detail: data.detail || 'F13 Espresso server proxy connected.',
      };
    }

    const customProxy = resolveReachableCustomProxy(proxyBaseUrl);
    if (customProxy) {
      try {
        const probe = await fetch(`${customProxy}/api/state`, { method: 'GET' });
        if (probe.ok) {
          return {
            ok: true,
            httpStatus: probe.status,
            source: 'local-proxy',
            detail: `Connected to local F13 proxy at ${customProxy} (HTTP ${probe.status}).`,
          };
        }
        return {
          ok: false,
          httpStatus: probe.status,
          source: 'local-proxy',
          detail: `Local F13 proxy responded with HTTP ${probe.status}.`,
        };
      } catch (localErr) {
        return {
          ok: false,
          httpStatus: data.httpStatus ?? res.status,
          source: 'unavailable',
          detail:
            (data.detail ? `${data.detail} ` : '') +
            `Local proxy (${customProxy}) unreachable: ${
              localErr instanceof Error ? localErr.message : 'network error'
            }`,
        };
      }
    }

    return {
      ok: false,
      httpStatus: data.httpStatus ?? res.status,
      source: 'unavailable',
      detail: data.detail || `F13 test returned HTTP ${data.httpStatus ?? res.status}.`,
    };
  } catch (err) {
    return {
      ok: false,
      httpStatus: 0,
      source: 'unavailable',
      detail: err instanceof Error ? err.message : 'Unable to reach /api/partners/f13/test',
    };
  }
}
