/**
 * Unified Partner API Client (AI Studio Server Routes First, Local Server Fallback)
 *
 * Feature Overview:
 * Bridges the browser UI with Co-Host's same-origin Express partner endpoints
 * (`/api/partners/*`, which read AI Studio project secrets strictly on the
 * server) and falls back cleanly to the seller's local server
 * (`http://localhost:8013/api/*`) whenever an AI Studio secret is not yet
 * configured.
 * - `fetchPartnerStatus`: combines `/api/partners/status` (Gemini, Tavily,
 *   Gradium, ClickHouse) with `checkServerConnection` (F13 local server) to
 *   populate the Settings partner status row with live harmless checks.
 * - `searchWebWithFallback`: calls `GET /api/partners/search` first, then falls
 *   back to `searchTavily(localServerBaseUrl, query)`.
 * - `recordEventWithFallback`: writes to `POST /api/partners/event` (ClickHouse
 *   Cloud or server memory) and mirrors to `postAnalyticsEvent(localServerBaseUrl)`
 *   so the seller's local dashboard stays in sync too.
 * - `fetchStatsWithFallback`: reads `GET /api/partners/stats` (ClickHouse Cloud
 *   first), then tries local server `fetchStats`, then falls back to server
 *   in-memory aggregation.
 * - `fetchServerGradiumAudio`: calls `POST /api/partners/tts` to stream audio
 *   once `gradiumTTS(text, lang)` is wired with workshop docs.
 *
 * Use Cases:
 * - Seamless zero-secret browser operation whether keys live in AI Studio
 *   secrets, in the local laptop `.env`, or a mix of both.
 * - Driving the Settings live Partner Status Row without exposing any key values.
 */

import { APP_CONFIG } from '../config/appConfig';
import type {
  AikidoAuditReport,
  AikidoScanReport,
  AnalyticsEventPayload,
  ClickHouseInventoryItem,
  ClickHouseOverview,
  F13DrawOptions,
  F13DrawResponse,
  PartnerHealthItem,
  PartnerStatusReport,
  Product,
  StatsRow,
  SupportedLang,
  TavilySearchResult,
  YouTubeChatResponse,
} from '../types/cohost';
import { logFunctionCall } from '../utils/logger';
import {
  checkServerConnection,
  drawWithF13,
  fetchStats,
  postAnalyticsEvent,
  searchTavily,
} from './localServerClient';
import { sanitizeSvgString } from './svgSanitizer';

export type StatsSourceKind = 'clickhouse' | 'local-server' | 'memory';

/**
 * Helper to call a same-origin Express route with an explicit timeout.
 *
 * @param path - Same-origin API path (e.g. `/api/partners/status`).
 * @param init - Standard RequestInit options.
 * @param timeoutMs - Maximum wait time before aborting.
 * @returns Fetch Response.
 */
async function fetchPartnerEndpoint(
  path: string,
  init: RequestInit,
  timeoutMs = 10_000
): Promise<Response> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(path, { ...init, signal: controller.signal });
  } finally {
    window.clearTimeout(timer);
  }
}

/**
 * Fetch live harmless partner connectivity status for Settings:
 * - Gemini, Tavily, Gradium, ClickHouse from `GET /api/partners/status`
 * - F13 local server from `checkServerConnection(localServerBaseUrl)`
 * Never returns or logs any secret values.
 *
 * @param localServerBaseUrl - Normalized local Co-Host server URL (e.g. `http://localhost:8013`).
 * @returns Complete `PartnerStatusReport`.
 */
export async function fetchPartnerStatus(
  localServerBaseUrl: string
): Promise<PartnerStatusReport> {
  logFunctionCall('fetchPartnerStatus', { localServerBaseUrl });

  const fallbackFail = (mode: string, detail: string): PartnerHealthItem => ({
    ok: false,
    mode,
    detail,
  });

  const [serverStatus, f13Probe] = await Promise.all([
    fetchPartnerEndpoint('/api/partners/status', { method: 'GET' }, 12_000)
      .then(async (res) => {
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        return (await res.json()) as {
          gemini: PartnerHealthItem;
          f13?: PartnerHealthItem;
          tavily: PartnerHealthItem;
          gradium: PartnerHealthItem;
          clickhouse: PartnerHealthItem;
          aikido?: PartnerHealthItem;
        };
      })
      .catch((err) => {
        const msg = err instanceof Error ? err.message : 'Status check failed';
        return {
          gemini: fallbackFail('unavailable', msg),
          f13: fallbackFail('offline', msg),
          tavily: fallbackFail('unavailable', msg),
          gradium: fallbackFail('browser voice', 'Using browser speechSynthesis.'),
          clickhouse: fallbackFail('memory', 'Using in-memory fallback.'),
          aikido: fallbackFail('audit unavailable', msg),
        };
      }),
    checkServerConnection(localServerBaseUrl),
  ]);

  const f13: PartnerHealthItem = serverStatus.f13?.ok
    ? serverStatus.f13
    : f13Probe.reachable
      ? {
          ok: true,
          mode: 'local server :8013',
          detail: `Connected to local F13 proxy at ${localServerBaseUrl} (v${f13Probe.version ?? 0}).`,
        }
      : {
          ok: false,
          mode: serverStatus.f13?.mode || 'configure key or :8013',
          detail:
            serverStatus.f13?.detail ||
            `Set ESPRESSO_API_KEY in server secrets or run local server at ${localServerBaseUrl}.`,
        };

  return {
    gemini: serverStatus.gemini,
    f13,
    tavily: serverStatus.tavily,
    gradium: serverStatus.gradium,
    clickhouse: serverStatus.clickhouse,
    aikido: serverStatus.aikido,
  };
}

/**
 * Generate a labelled F13 Espresso SVG (plus optional 1:1 raster PNG when
 * `photo: true`) using the server-side F13 Espresso Cloud proxy first
 * (`POST /api/partners/f13/draw`), seamlessly falling back to the seller's
 * local server (`POST <baseUrl>/api/draw`) when `ESPRESSO_API_KEY` is unset.
 *
 * @param localServerBaseUrl - Normalized local Co-Host server URL.
 * @param options - F13 draw options (text, optional imageDataUrl, labels, 55-lang code, photo).
 * @param onTickSeconds - Optional elapsed seconds callback.
 * @returns Sanitized `F13DrawResponse`.
 */
export async function drawWithF13CloudOrLocal(
  localServerBaseUrl: string,
  options: F13DrawOptions,
  onTickSeconds?: (elapsedSec: number) => void
): Promise<F13DrawResponse> {
  logFunctionCall('drawWithF13CloudOrLocal', {
    language: options.language ?? 'en',
    labels: options.labels !== false,
    photo: Boolean(options.photo),
    hasImage: Boolean(options.imageDataUrl),
  });

  const startedAt = Date.now();
  const tickTimer = onTickSeconds
    ? window.setInterval(() => {
        onTickSeconds(Math.max(1, Math.round((Date.now() - startedAt) / 1000)));
      }, 500)
    : null;

  try {
    try {
      const res = await fetchPartnerEndpoint(
        '/api/partners/f13/draw',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(options),
        },
        APP_CONFIG.f13Espresso.timeoutMs
      );
      const data = (await res.json().catch(() => ({}))) as Partial<F13DrawResponse> & {
        configured?: boolean;
        error?: string;
      };
      if (res.ok && data.svg) {
        return {
          svg: sanitizeSvgString(data.svg),
          photoDataUrl: data.photoDataUrl ?? null,
          photoWidth: data.photoWidth ?? null,
          photoHeight: data.photoHeight ?? null,
          seconds: data.seconds ?? Number(((Date.now() - startedAt) / 1000).toFixed(1)),
          source: 'f13-cloud',
          language: data.language || options.language || 'en',
        };
      }
      if (data.configured === true && data.error) {
        throw new Error(data.error);
      }
    } catch (cloudErr) {
      // Only fall back to local :8013 when ESPRESSO_API_KEY is not configured on the server.
      if (cloudErr instanceof Error && !/not configured/i.test(cloudErr.message)) {
        // Check if local server is reachable before rethrowing cloud error.
        const probe = await checkServerConnection(localServerBaseUrl);
        if (!probe.reachable) {
          throw cloudErr;
        }
      }
    }

    const local = await drawWithF13(
      localServerBaseUrl,
      {
        request: options.request,
        labels: options.labels !== false,
        language: (options.language || 'en') as SupportedLang,
        image: options.imageDataUrl,
      },
      undefined
    );

    return {
      svg: local.svg,
      photoDataUrl: null,
      seconds: local.seconds,
      source: 'local-server',
      language: options.language || 'en',
      cacheId: local.cacheId,
    };
  } finally {
    if (tickTimer !== null) {
      window.clearInterval(tickTimer);
    }
  }
}

/**
 * Sync the seller's catalog products into ClickHouse `cohost_products`
 * (`POST /api/partners/inventory`).
 *
 * @param products - Array of catalog `Product` entries.
 * @returns Destination (`'clickhouse'` or `'memory'`) and synced count.
 */
export async function syncProductInventoryClient(
  products: Product[]
): Promise<{ ok: boolean; source: 'clickhouse' | 'memory'; count: number }> {
  logFunctionCall('syncProductInventoryClient', { count: products.length });
  try {
    const res = await fetchPartnerEndpoint(
      '/api/partners/inventory',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          products: products.map((p) => ({
            id: p.id,
            sku: p.sku,
            name: p.name,
            price: p.price,
            stockQty: p.stockQty,
            category: p.category,
            buyLink: p.buyLink,
            facts: p.facts,
            svgs: Object.fromEntries(
              Object.entries(p.svgs)
                .filter(([, v]) => Boolean(v))
                .map(([k]) => [k, '<svg/>'])
            ),
          })),
        }),
      },
      10_000
    );
    if (!res.ok) {
      return { ok: false, source: 'memory', count: 0 };
    }
    return (await res.json()) as { ok: boolean; source: 'clickhouse' | 'memory'; count: number };
  } catch {
    return { ok: false, source: 'memory', count: 0 };
  }
}

/**
 * Fetch deduplicated product inventory rows from ClickHouse `cohost_products`
 * (`GET /api/partners/inventory`).
 *
 * @returns Source (`'clickhouse'` or `'memory'`) and inventory rows.
 */
export async function fetchProductInventoryClient(): Promise<{
  source: 'clickhouse' | 'memory';
  items: ClickHouseInventoryItem[];
}> {
  logFunctionCall('fetchProductInventoryClient');
  const res = await fetchPartnerEndpoint('/api/partners/inventory', { method: 'GET' }, 10_000);
  if (!res.ok) {
    throw new Error(`Inventory fetch failed (HTTP ${res.status})`);
  }
  return (await res.json()) as {
    source: 'clickhouse' | 'memory';
    items: ClickHouseInventoryItem[];
  };
}

/**
 * Perform Tavily web search via our Express server (`/api/partners/search`)
 * first, falling back to the seller's local server (`<baseUrl>/api/search`)
 * when `TAVILY_API_KEY` is not set in AI Studio secrets.
 *
 * @param localServerBaseUrl - Normalized local Co-Host server URL.
 * @param query - Search query combining product name and viewer question.
 * @returns Tavily search results and origin source (`'server'` or `'local-server'`).
 */
export async function searchWebWithFallback(
  localServerBaseUrl: string,
  query: string
): Promise<{ results: TavilySearchResult[]; source: 'server' | 'local-server' }> {
  logFunctionCall('searchWebWithFallback', { queryLength: query.length });

  try {
    const res = await fetchPartnerEndpoint(
      `/api/partners/search?q=${encodeURIComponent(query)}`,
      { method: 'GET' },
      12_000
    );
    if (res.ok) {
      const data = (await res.json()) as {
        configured?: boolean;
        results?: TavilySearchResult[];
      };
      if (data.configured && Array.isArray(data.results)) {
        return { results: data.results, source: 'server' };
      }
    }
  } catch {
    // Fall through to local server Tavily proxy.
  }

  const localRes = await searchTavily(localServerBaseUrl, query);
  return { results: localRes.results, source: 'local-server' };
}

/**
 * Record an analytics event to ClickHouse via our Express server
 * (`POST /api/partners/event`) and also mirror it best-effort to the local
 * server (`POST <baseUrl>/api/event`) so OBS/local dashboard stay synchronized.
 *
 * @param localServerBaseUrl - Normalized local Co-Host server URL.
 * @param event - Structured analytics event payload.
 * @returns Storage destination (`'clickhouse'`, `'local-server'`, or `'memory'`).
 */
export async function recordEventWithFallback(
  localServerBaseUrl: string,
  event: AnalyticsEventPayload
): Promise<StatsSourceKind> {
  logFunctionCall('recordEventWithFallback', {
    kind: event.kind,
    product_id: event.product_id,
    label: event.label ?? '',
    blocked: Boolean(event.blocked),
  });

  const payload: AnalyticsEventPayload = {
    ts: Date.now(),
    session: APP_CONFIG.localServer.sessionName,
    ...event,
  };

  let serverDest: 'clickhouse' | 'memory' | null = null;
  try {
    const res = await fetchPartnerEndpoint(
      '/api/partners/event',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      },
      8000
    );
    if (res.ok) {
      const data = (await res.json()) as { ok?: boolean; source?: 'clickhouse' | 'memory' };
      if (data.source === 'clickhouse') {
        serverDest = 'clickhouse';
      } else {
        serverDest = 'memory';
      }
    }
  } catch {
    // Ignore and still try local server.
  }

  // Also mirror to local server (non-blocking if ClickHouse Cloud already succeeded).
  const localOk = await postAnalyticsEvent(localServerBaseUrl, payload);
  if (serverDest === 'clickhouse') {
    return 'clickhouse';
  }
  if (localOk) {
    return 'local-server';
  }
  return 'memory';
}

/**
 * Fetch top asked-about parts stats:
 * 1. Express server `GET /api/partners/stats` (ClickHouse Cloud when configured).
 * 2. Local server `GET <baseUrl>/api/stats` (if running on laptop).
 * 3. Express server in-memory rows (always available).
 *
 * @param localServerBaseUrl - Normalized local Co-Host server URL.
 * @returns Ranked `StatsRow[]` and active source label.
 */
export async function fetchStatsWithFallback(
  localServerBaseUrl: string
): Promise<{ rows: StatsRow[]; source: StatsSourceKind }> {
  logFunctionCall('fetchStatsWithFallback', { localServerBaseUrl });

  let serverMemoryRows: StatsRow[] = [];
  try {
    const res = await fetchPartnerEndpoint('/api/partners/stats', { method: 'GET' }, 8000);
    if (res.ok) {
      const data = (await res.json()) as {
        source?: 'clickhouse' | 'memory';
        rows?: StatsRow[];
      };
      const rows = Array.isArray(data.rows) ? data.rows : [];
      if (data.source === 'clickhouse') {
        return { rows, source: 'clickhouse' };
      }
      serverMemoryRows = rows;
    }
  } catch {
    // Fall through to local server.
  }

  try {
    const localRows = await fetchStats(localServerBaseUrl);
    return { rows: localRows, source: 'local-server' };
  } catch {
    return { rows: serverMemoryRows, source: 'memory' };
  }
}

/**
 * Request Gradium synthesized audio from our Express server (`POST /api/partners/tts`).
 * Returns `null` until `gradiumTTS(text, lang)` is wired with workshop docs so
 * `voiceService` falls back cleanly to local server `/api/tts` or `speechSynthesis`.
 *
 * @param text - Clean sentence text to speak.
 * @param lang - Supported language code.
 * @returns Audio Blob or `null` if unavailable.
 */
export async function fetchServerGradiumAudio(
  text: string,
  lang: SupportedLang
): Promise<Blob | null> {
  logFunctionCall('fetchServerGradiumAudio', { textLength: text.length, lang });
  try {
    const res = await fetchPartnerEndpoint(
      '/api/partners/tts',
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

/**
 * Fetch the live ClickHouse `cohost_events` schema structure, event-kind counts,
 * and recent streaming events from `GET /api/partners/clickhouse-overview`.
 *
 * @returns `ClickHouseOverview`.
 */
export async function fetchClickHouseOverviewClient(): Promise<ClickHouseOverview> {
  logFunctionCall('fetchClickHouseOverviewClient');
  const res = await fetchPartnerEndpoint('/api/partners/clickhouse-overview', { method: 'GET' }, 10_000);
  if (!res.ok) {
    throw new Error(`ClickHouse overview failed (HTTP ${res.status})`);
  }
  return (await res.json()) as ClickHouseOverview;
}

/**
 * Run a live Aikido codebase security audit via `GET /api/partners/security/audit`.
 *
 * @returns `AikidoAuditReport`.
 */
export async function fetchSecurityAudit(): Promise<AikidoAuditReport> {
  logFunctionCall('fetchSecurityAudit');
  const res = await fetchPartnerEndpoint('/api/partners/security/audit', { method: 'GET' }, 12_000);
  if (!res.ok) {
    throw new Error(`Security audit failed (HTTP ${res.status})`);
  }
  return (await res.json()) as AikidoAuditReport;
}

/**
 * Scan a specific uploaded or pasted SVG/code file via `POST /api/partners/security/scan`.
 *
 * @param filename - File name being inspected.
 * @param content - UTF-8 file text content.
 * @returns `AikidoScanReport` with findings and safe sanitized SVG preview.
 */
export async function scanFileSecurity(
  filename: string,
  content: string
): Promise<AikidoScanReport> {
  logFunctionCall('scanFileSecurity', { filename, bytes: content.length });
  const res = await fetchPartnerEndpoint(
    '/api/partners/security/scan',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ filename, content }),
    },
    10_000
  );
  const json = (await res.json().catch(() => ({}))) as AikidoScanReport & { error?: string };
  if (!res.ok) {
    throw new Error(json.error || `Security scan failed (HTTP ${res.status})`);
  }
  return json;
}

/**
 * Poll server-side YouTube Live Chat API (`GET /api/partners/youtube-chat`)
 * without ever exposing `YOUTUBE_API_KEY` to the browser.
 *
 * @param params - Optional `videoId`, `liveChatId`, and `pageToken`.
 * @returns `YouTubeChatResponse`.
 */
export async function pollYouTubeChatClient(params: {
  videoId?: string;
  liveChatId?: string;
  pageToken?: string | null;
}): Promise<YouTubeChatResponse> {
  logFunctionCall('pollYouTubeChatClient', {
    hasVideoId: Boolean(params.videoId),
    hasLiveChatId: Boolean(params.liveChatId),
  });
  const qs = new URLSearchParams();
  if (params.videoId) qs.set('videoId', params.videoId);
  if (params.liveChatId) qs.set('liveChatId', params.liveChatId);
  if (params.pageToken) qs.set('pageToken', params.pageToken);

  const res = await fetchPartnerEndpoint(
    `/api/partners/youtube-chat?${qs.toString()}`,
    { method: 'GET' },
    10_000
  );
  if (!res.ok) {
    throw new Error(`YouTube chat poll failed (HTTP ${res.status})`);
  }
  return (await res.json()) as YouTubeChatResponse;
}
