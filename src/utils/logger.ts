/**
 * Centralized Structured Info Logger for Co-Host
 *
 * Feature Overview:
 * Provides uniform info-level logging across both browser and server modules for:
 * 1) Every significant function invocation (recording function name and sanitized
 *    arguments).
 * 2) Every Gemini GenAI SDK call (recording operation, model name, prompt,
 *    configuration, duration, and structured output) with all base64/binary
 *    `inlineData` and data URLs automatically stripped so logs stay crisp and
 *    readable while secrets remain redacted.
 *
 * Use Cases:
 * - Tracing live-shopping pipeline execution (SVG sanitization, scene graph
 *   extraction, chat guard, Tavily search, OBS state push, Gradium voice).
 * - Auditing exact Gemini prompts, schemas, and outputs during hackathon demos
 *   without leaking API keys or dumping megabytes of image/SVG strings.
 */

const INLINE_DATA_PLACEHOLDER = '[inlineData stripped]';
const DATA_URL_PLACEHOLDER = '[dataURL stripped]';
const MAX_STRING_LOG_LENGTH = 1200;

/**
 * Recursively sanitize an arbitrary payload for info logging by stripping
 * `inlineData`, base64 data URLs, oversized SVG strings, and secret keys while
 * keeping prompts, model names, schemas, and structured fields intact.
 *
 * @param value - Any value passed as a function parameter or GenAI payload.
 * @param depth - Current recursion depth to guard against deep or circular objects.
 * @returns A log-safe deep copy of the value.
 */
export function stripInlineData(value: unknown, depth = 0): unknown {
  if (depth > 8) {
    return '[max depth reached]';
  }
  if (value === null || value === undefined) {
    return value;
  }
  if (typeof value === 'string') {
    if (value.startsWith('data:') && value.includes(';base64,')) {
      const header = value.slice(0, value.indexOf(';base64,') + 8);
      return `${header}${DATA_URL_PLACEHOLDER} (${value.length} chars)`;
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
        lower.includes('authorization') ||
        lower.includes('secret') ||
        lower.includes('password') ||
        lower.includes('token')
      ) {
        out[key] = '[redacted]';
      } else if (key === 'inlineData' && val && typeof val === 'object') {
        const inlineObj = val as { mimeType?: string; data?: string };
        out[key] = {
          mimeType: inlineObj.mimeType ?? 'unknown',
          data: `${INLINE_DATA_PLACEHOLDER} (${inlineObj.data?.length ?? 0} chars)`,
        };
      } else if (key === 'b64_json' && typeof val === 'string') {
        out[key] = `${INLINE_DATA_PLACEHOLDER} (${val.length} chars)`;
      } else if (key === 'svg' && typeof val === 'string' && val.length > 200) {
        out[key] = `[svg ${val.length} chars]`;
      } else {
        out[key] = stripInlineData(val, depth + 1);
      }
    }
    return out;
  }
  return String(value);
}

/**
 * Log a function call at info level with its sanitized parameter map.
 *
 * @param fnName - Descriptive name of the invoked function.
 * @param params - Optional parameter dictionary to record.
 */
export function logFunctionCall(fnName: string, params?: Record<string, unknown>): void {
  const sanitizedParams = params ? stripInlineData(params) : {};
  console.info(`[CoHost][FN] ${fnName}`, sanitizedParams);
}

/**
 * Log a Gemini GenAI API call at info level with model, prompt, config, output,
 * and duration, automatically stripping any inline binary/image data.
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
  const sanitized = {
    operation: details.operation,
    model: details.model,
    prompt: stripInlineData(details.prompt),
    config: stripInlineData(details.config),
    output: stripInlineData(details.output),
    error: details.error instanceof Error ? details.error.message : stripInlineData(details.error),
    durationMs: details.durationMs,
  };
  console.info(`[CoHost][GenAI] ${details.operation}`, sanitized);
}
