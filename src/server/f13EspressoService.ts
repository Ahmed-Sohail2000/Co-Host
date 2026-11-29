/**
 * Server-Side F13 Espresso SVG Generation Service
 *
 * Feature Overview:
 * Connects directly from the Express backend to the official F13 Espresso
 * OpenAI-compatible API (`https://ls-espresso-openai-yezmxbhcwq-ew.a.run.app/v1`)
 * using `process.env.ESPRESSO_API_KEY` (or `process.env.F13_API_KEY`) so API
 * credentials stay strictly server-side and never reach the browser.
 * Supports every documented F13 Espresso capability:
 * - Text-to-SVG generation (drawings, textbook diagrams, charts, maps up to 8,000 chars)
 * - Reference image-to-SVG generation (PNG, JPEG, WebP up to 5 MB via OpenAI `image_url`)
 * - Part labelling (`labels: true | false`)
 * - All 55 official F13 Espresso language codes (`language`)
 * - Optional aligned 1:1 raster photo output (`photo: true` returning `generated_image.image.b64_json`)
 * - Official retry & timeout handling: 300s timeout, single retry on 502/504,
 *   `Retry-After` wait on 429, and clear diagnostics for 401 (48h key expiry)
 *   and 422 (`unsupported_request`).
 * - Lightweight `GET /models` health probe for the Partner Status strip.
 *
 * Use Cases:
 * - Generating labelled multi-language product vector overlays directly from
 *   AI Studio secrets without requiring a separate local proxy.
 * - Producing photo + aligned SVG pairs for live Drawing ↔ Photo cross-fades.
 */

import { APP_CONFIG, F13_ALL_LANGUAGES } from '../config/appConfig.ts';
import type {
  F13DrawOptions,
  F13DrawResponse,
  F13LanguageCode,
  PartnerHealthItem,
} from '../types/cohost';
import { logFunctionCall } from '../utils/logger.ts';

const VALID_F13_LANG_SET = new Set<string>(F13_ALL_LANGUAGES.map((l) => l.code));

export class F13UnsupportedRequestError extends Error {
  public readonly code = 'unsupported_request';
  constructor(message: string) {
    super(message);
    this.name = 'F13UnsupportedRequestError';
  }
}

export interface F13OpenAiRequestBody {
  model: string;
  messages: Array<{
    role: 'user';
    content:
      | string
      | Array<
          | { type: 'text'; text: string }
          | { type: 'image_url'; image_url: { url: string } }
        >;
  }>;
  labels: boolean;
  photo: boolean;
  language?: string;
}

/**
 * Resolve the configured F13 Espresso API key strictly from server environment.
 *
 * @returns Trimmed API key string or empty string if unconfigured.
 */
function getEspressoApiKey(): string {
  return (process.env.ESPRESSO_API_KEY || process.env.F13_API_KEY || '').trim();
}

/**
 * Resolve the validated F13 Espresso API base URL (defaults to official cloud endpoint).
 *
 * @returns Normalized base URL without trailing slash.
 */
function getEspressoBaseUrl(): string {
  const raw = (process.env.ESPRESSO_BASE_URL || APP_CONFIG.f13Espresso.baseUrl).trim();
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString().replace(/\/+$/, '');
    }
  } catch {
    // Fall back to default official endpoint.
  }
  return APP_CONFIG.f13Espresso.baseUrl;
}

/**
 * Check whether an F13 Espresso API key is present on the server.
 *
 * @returns True if `ESPRESSO_API_KEY` or `F13_API_KEY` is configured.
 */
export function isF13EspressoConfigured(): boolean {
  return Boolean(getEspressoApiKey());
}

/**
 * Normalize a requested language code against the official 55 F13 Espresso
 * language codes, falling back to `'en'` when unrecognized.
 *
 * @param language - Requested language code.
 * @returns Official F13 language code.
 */
export function normalizeF13Language(language?: string): F13LanguageCode {
  const trimmed = String(language ?? '').trim();
  if (VALID_F13_LANG_SET.has(trimmed)) {
    return trimmed;
  }
  const lower = trimmed.toLowerCase();
  const match = F13_ALL_LANGUAGES.find((item) => item.code.toLowerCase() === lower);
  return match ? match.code : APP_CONFIG.f13Espresso.defaultLanguage;
}

/**
 * Validate an optional base64 reference image data URL against F13 Espresso's
 * documented format and size rules (PNG, JPEG, or WebP, max 5 MB).
 *
 * @param imageDataUrl - Optional base64 data URL.
 * @returns Validated data URL or undefined.
 */
export function validateF13ReferenceImage(imageDataUrl?: string): string | undefined {
  if (!imageDataUrl || !imageDataUrl.trim()) {
    return undefined;
  }
  const trimmed = imageDataUrl.trim();
  const match = trimmed.match(/^data:(image\/(?:png|jpeg|jpg|webp));base64,([A-Za-z0-9+/=\s]+)$/i);
  if (!match) {
    throw new Error('Reference image must be a PNG, JPEG, or WebP data URL.');
  }
  const mime = match[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : match[1].toLowerCase();
  const cleanB64 = match[2].replace(/\s+/g, '');
  const estimatedBytes = Math.floor((cleanB64.length * 3) / 4);
  if (estimatedBytes > APP_CONFIG.f13Espresso.maxImageBytes) {
    throw new Error('Reference image exceeds F13 Espresso 5 MB limit.');
  }
  return `data:${mime};base64,${cleanB64}`;
}

/**
 * Build a spec-compliant F13 Espresso `/v1/chat/completions` request payload.
 * Sends `labels: true` and `photo: true` by default, and includes `language`
 * whenever the requested language is not English (`'en'`).
 *
 * @param options - F13 draw request options (`request`, `labels`, `language`, `photo`, `imageDataUrl`).
 * @returns OpenAI-compatible JSON request body for F13 Espresso.
 */
export function buildF13RequestBody(options: F13DrawOptions): F13OpenAiRequestBody {
  const requestText = String(options.request ?? '')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, ' ')
    .trim()
    .slice(0, APP_CONFIG.f13Espresso.maxRequestChars);

  if (!requestText) {
    throw new Error('F13 Espresso request prompt cannot be empty.');
  }

  const language = normalizeF13Language(options.language);
  const labels = options.labels !== false;
  const photo = options.photo !== false;
  const validatedImage = validateF13ReferenceImage(options.imageDataUrl);

  const content = validatedImage
    ? [
        { type: 'text' as const, text: requestText },
        { type: 'image_url' as const, image_url: { url: validatedImage } },
      ]
    : requestText;

  const body: F13OpenAiRequestBody = {
    model: APP_CONFIG.f13Espresso.model,
    messages: [{ role: 'user', content }],
    labels,
    photo,
  };

  if (language !== 'en') {
    body.language = language;
  }

  return body;
}

/**
 * Run a harmless `GET /v1/models` probe against F13 Espresso to verify that
 * `ESPRESSO_API_KEY` is valid and has not exceeded its 48-hour lifetime.
 *
 * @returns `PartnerHealthItem` for the Settings & Dashboard status strip.
 */
export async function checkF13EspressoHealth(): Promise<PartnerHealthItem> {
  logFunctionCall('checkF13EspressoHealth');
  const apiKey = getEspressoApiKey();
  if (!apiKey) {
    return {
      ok: false,
      mode: 'local fallback',
      detail: 'ESPRESSO_API_KEY not set in server secrets (will use local server :8013 if online).',
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), APP_CONFIG.f13Espresso.healthTimeoutMs);
  try {
    const res = await fetch(`${getEspressoBaseUrl()}/models`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: controller.signal,
    });
    if (res.ok) {
      return {
        ok: true,
        mode: 'F13 Espresso Cloud',
        detail: 'Connected to F13 Espresso (/v1/models OK, 55 languages & photo:true ready).',
      };
    }
    if (res.status === 401) {
      return {
        ok: false,
        mode: 'key expired',
        detail: 'ESPRESSO_API_KEY returned 401 (check key or 48-hour expiry).',
      };
    }
    return {
      ok: false,
      mode: `HTTP ${res.status}`,
      detail: `F13 Espresso /models check returned HTTP ${res.status}.`,
    };
  } catch (err) {
    return {
      ok: false,
      mode: 'unreachable',
      detail: err instanceof Error ? err.message.slice(0, 140) : 'F13 Espresso unreachable',
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Generate a labelled SVG and aligned 1024×1024 raster PNG (`photo: true`)
 * directly via F13 Espresso's `POST /v1/chat/completions` endpoint.
 * Implements 300s timeout, single retry on 502/504, 1s wait on 429, and typed
 * `F13UnsupportedRequestError` on 422 for single-pass Gemini rephrasing.
 *
 * @param options - F13 drawing options.
 * @returns `F13DrawResponse` containing raw SVG, aligned photo data URL, and timing.
 */
export async function drawWithEspressoServer(options: F13DrawOptions): Promise<F13DrawResponse> {
  const body = buildF13RequestBody(options);
  const resolvedLang = body.language || 'en';
  logFunctionCall('drawWithEspressoServer', {
    model: body.model,
    language: resolvedLang,
    labels: body.labels,
    photo: body.photo,
    hasReferenceImage: Array.isArray(body.messages[0].content),
    promptLength: options.request.length,
  });

  const apiKey = getEspressoApiKey();
  if (!apiKey) {
    throw new Error('ESPRESSO_API_KEY is not configured in server secrets.');
  }

  const startedAt = Date.now();
  const maxAttempts = 1 + APP_CONFIG.f13Espresso.maxRetries;
  const endpoint = `${getEspressoBaseUrl()}/chat/completions`;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), APP_CONFIG.f13Espresso.timeoutMs);

    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });

      const json = (await res.json().catch(() => ({}))) as {
        choices?: Array<{ message?: { content?: string } }>;
        generated_image?: {
          svg?: string;
          image?: {
            format?: string;
            width?: number;
            height?: number;
            b64_json?: string;
          };
        };
        error?: { code?: string; message?: string };
      };

      if (res.ok) {
        const svg = json.choices?.[0]?.message?.content || json.generated_image?.svg || '';
        if (!svg || !svg.includes('<svg')) {
          throw new Error('F13 Espresso returned a response without valid SVG markup.');
        }

        const img = json.generated_image?.image;
        const photoDataUrl =
          img?.b64_json && img.b64_json.length > 20
            ? `data:image/${img.format || 'png'};base64,${img.b64_json}`
            : null;

        const seconds = Number(((Date.now() - startedAt) / 1000).toFixed(1));
        return {
          svg,
          photoDataUrl,
          photoWidth: img?.width ?? null,
          photoHeight: img?.height ?? null,
          seconds,
          source: 'f13-cloud',
          language: resolvedLang,
        };
      }

      if (res.status === 401) {
        throw new Error('F13 Espresso key rejected (401). Keys expire after 48 hours — refresh ESPRESSO_API_KEY.');
      }

      if (res.status === 422) {
        throw new F13UnsupportedRequestError(
          json.error?.message ||
            'F13 Espresso could not satisfy this request (422 unsupported_request).'
        );
      }

      const shouldRetry =
        attempt < maxAttempts &&
        (APP_CONFIG.f13Espresso.retryOnStatus.includes(res.status) ||
          res.status === APP_CONFIG.f13Espresso.rateLimitStatus);

      if (shouldRetry) {
        const retryAfterSec = Number(res.headers.get('retry-after') || '0');
        const waitMs =
          res.status === 429
            ? Number.isFinite(retryAfterSec) && retryAfterSec > 0
              ? Math.min(retryAfterSec * 1000, 10_000)
              : APP_CONFIG.f13Espresso.rateLimitWaitMs
            : 1000;
        await new Promise((resolve) => setTimeout(resolve, waitMs));
        continue;
      }

      throw new Error(json.error?.message || `F13 Espresso returned HTTP ${res.status}.`);
    } finally {
      clearTimeout(timer);
    }
  }

  throw new Error('F13 Espresso generation failed after retry.');
}
