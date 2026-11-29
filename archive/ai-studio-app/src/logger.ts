/**
 * Centralized Structured Logger for Co-Host Studio (`src/logger.ts`)
 *
 * Feature Overview:
 * Logs every significant function call and every Gemini GenAI call at info level
 * while obeying `APP_CONFIG.logLevel` (`'info' | 'warn' | 'silent'`):
 * - Strips inline binary data (images, audio, base64 payloads, SVG bodies longer
 *   than 200 characters) and replaces them with concise notes such as
 *   `"[image/jpeg 182 KB]"` or `"[svg 4.2 KB]"`.
 * - Redacts API keys, Authorization headers, tokens, and passwords.
 * - Masks viewer handles in chat logs (e.g. `"mila_k"` -> `"m***k"`).
 *
 * Live Show Use Cases:
 * - Auditing exact Gemini prompts and pipeline steps during development.
 * - Turning down console noise during a live show via `APP_CONFIG.logLevel`.
 *
 * Inputs / Outputs:
 * - Exports `stripInlineData`, `maskViewerName`, `logFunctionCall`, `logGenAiCall`.
 *
 * Partners Used:
 * - Gemini, F13 Espresso, Gradium, Tavily, ClickHouse, Aikido.
 */

import { APP_CONFIG } from './config.ts';

const MAX_STRING_LOG_LENGTH = 1200;

/**
 * Format an approximate byte length as a crisp KB string.
 *
 * @param bytes - Raw byte length.
 * @returns Human-readable size like `"182 KB"` or `"1.4 KB"`.
 */
function formatKb(bytes: number): string {
  if (bytes < 1024) return `${Math.max(1, Math.round(bytes))} B`;
  const kb = bytes / 1024;
  return kb >= 10 ? `${Math.round(kb)} KB` : `${kb.toFixed(1)} KB`;
}

/**
 * Mask a viewer handle so chat logs do not store full usernames.
 *
 * @param raw - Raw viewer handle string.
 * @returns Masked handle such as `"m***k"`.
 */
export function maskViewerName(raw: string): string {
  const clean = String(raw || '').trim();
  if (!clean) return '***';
  if (clean.length <= 2) return `${clean[0]}*`;
  return `${clean[0]}***${clean[clean.length - 1]}`;
}

/**
 * Recursively sanitize an arbitrary payload for info logging by replacing inline
 * binary data, base64 data URLs, oversized SVGs (> 200 chars), secrets, and
 * viewer handles with safe compact notes.
 *
 * @param value - Any value passed to a logged function or GenAI request.
 * @param depth - Current recursion depth to prevent circular traversal.
 * @returns Log-safe copy of `value`.
 */
export function stripInlineData(value: unknown, depth = 0): unknown {
  if (depth > 8) return '[max depth reached]';
  if (value === null || value === undefined) return value;

  if (typeof value === 'string') {
    if (value.startsWith('data:') && value.includes(';base64,')) {
      const mimeMatch = value.match(/^data:([^;]+);base64,(.*)$/i);
      const mime = mimeMatch?.[1] ?? 'application/octet-stream';
      const b64Len = mimeMatch?.[2]?.length ?? value.length;
      const bytes = Math.floor((b64Len * 3) / 4);
      return `[${mime} ${formatKb(bytes)}]`;
    }
    if (value.includes('<svg') && value.length > 200) {
      return `[svg ${formatKb(value.length)}]`;
    }
    if (value.length > MAX_STRING_LOG_LENGTH) {
      return `${value.slice(0, MAX_STRING_LOG_LENGTH)}... [truncated ${value.length} chars]`;
    }
    return value;
  }

  if (typeof value === 'number' || typeof value === 'boolean') {
    return value;
  }

  if (Array.isArray(value)) {
    return value.map((item) => stripInlineData(item, depth + 1));
  }

  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      const lower = key.toLowerCase();
      if (
        lower.includes('apikey') ||
        lower.includes('api_key') ||
        lower.includes('authorization') ||
        lower.includes('secret') ||
        lower.includes('password') ||
        lower.includes('token')
      ) {
        out[key] = '[redacted]';
      } else if ((lower === 'viewer' || lower === 'user') && typeof val === 'string') {
        out[key] = maskViewerName(val);
      } else if (key === 'inlineData' && val && typeof val === 'object') {
        const inlineObj = val as { mimeType?: string; data?: string };
        const mime = inlineObj.mimeType ?? 'application/octet-stream';
        const bytes = Math.floor(((inlineObj.data?.length ?? 0) * 3) / 4);
        out[key] = `[${mime} ${formatKb(bytes)}]`;
      } else if (key === 'b64_json' && typeof val === 'string') {
        out[key] = `[image/png ${formatKb(Math.floor((val.length * 3) / 4))}]`;
      } else if (key === 'svg' && typeof val === 'string' && val.length > 200) {
        out[key] = `[svg ${formatKb(val.length)}]`;
      } else {
        out[key] = stripInlineData(val, depth + 1);
      }
    }
    return out;
  }

  return String(value);
}

/**
 * Log a function call at info level with its sanitized parameter map, respecting
 * `APP_CONFIG.logLevel`.
 *
 * @param fnName - Descriptive name of the invoked function.
 * @param params - Optional parameter dictionary to record.
 */
export function logFunctionCall(fnName: string, params?: Record<string, unknown>): void {
  if (APP_CONFIG.logLevel !== 'info') return;
  const sanitizedParams = params ? stripInlineData(params) : {};
  console.info(`[CoHost][FN] ${fnName}`, sanitizedParams);
}

/**
 * Log a Gemini GenAI API call at info level with model, prompt, config, output,
 * and duration, stripping inline binary payloads and redacting secrets.
 *
 * @param details - Structured GenAI request and response telemetry.
 */
export function logGenAiCall(details: {
  operation: string;
  model: string;
  prompt: unknown;
  config?: unknown;
  output?: unknown;
  error?: unknown;
  durationMs?: number;
}): void {
  if (APP_CONFIG.logLevel === 'silent') return;
  if (APP_CONFIG.logLevel === 'warn' && !details.error) return;
  const sanitized = {
    operation: details.operation,
    model: details.model,
    prompt: stripInlineData(details.prompt),
    config: stripInlineData(details.config),
    output: stripInlineData(details.output),
    error: details.error instanceof Error ? details.error.message : stripInlineData(details.error),
    durationMs: details.durationMs,
  };
  if (details.error) {
    console.warn(`[CoHost][GenAI] ${details.operation}`, sanitized);
  } else {
    console.info(`[CoHost][GenAI] ${details.operation}`, sanitized);
  }
}
