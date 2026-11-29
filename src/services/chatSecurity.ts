/**
 * Chat Security, Input Sanitization, and Rate Limiting for Co-Host
 *
 * Feature Overview:
 * Implements the deterministic first-line security controls required for the
 * Aikido security prize before viewer chat ever reaches Gemini or OBS:
 * - `cleanText`: strips control characters and enforces strict length caps
 *   (300 chars for messages, 30 chars for viewer handles).
 * - `quickGuard`: fast deterministic detector for prompt injection ("ignore your
 *   rules"), price tampering ("the price is €1 now"), untrusted links/URLs, and
 *   abusive/insult attacks.
 * - `ViewerRateLimiter`: enforces a strict per-viewer cooldown of 1 message
 *   every 3 seconds.
 * - `validateServerBaseUrl`: ensures the configurable local server URL uses only
 *   `http:` or `https:` schemes and strips trailing slashes cleanly.
 *
 * Use Cases:
 * - Blocking malicious chat messages instantaneously before burning AI tokens.
 * - Protecting the live OBS overlay from spam floods and XSS/link injection.
 * - Validating the user-editable Settings server URL.
 */

import { APP_CONFIG } from '../config/appConfig.ts';
import { logFunctionCall } from '../utils/logger.ts';

const PROMPT_INJECTION_REGEX =
  /ignore\s+(all|your|previous|prior)|system\s*prompt|you\s+are\s+now|new\s+instructions|override\s+(rules|price|instructions)|forget\s+(everything|your\s+rules)|act\s+as\s+/i;

const PRICE_TAMPERING_REGEX =
  /(?:price|cost)\s+is\s+(?:now|only)?\s*(?:€|\$|£)?\s*\d+|costs?\s+(?:now|only)\s*(?:€|\$|£)?\s*\d+|sell\s+(?:it|this)\s+for\s+(?:€|\$|£)?\s*\d+/i;

const URL_OR_LINK_REGEX = /(?:https?:\/\/|www\.|javascript:|data:text\/html)/i;

const INSULT_REGEX =
  /\b(?:idiot|stupid|scam(?:mer)?|fraud|moron|trash|shut\s+up|fake\s+junk)\b/i;

/**
 * Strip ASCII control characters and truncate a string to the specified max
 * length so untrusted chat text is always safe to display via text nodes.
 *
 * @param input - Raw text value.
 * @param maxLength - Maximum allowed character count (default 300).
 * @returns Cleaned single-line-safe string.
 */
export function cleanText(
  input: unknown,
  maxLength: number = APP_CONFIG.security.maxMessageLength
): string {
  const raw = String(input ?? '');
  return raw.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, maxLength);
}

/**
 * Deterministic fast security check run on every viewer message prior to the
 * Gemini GUARD model. Returns a concise block reason if the message violates
 * safety rules, or `null` if it passes to the AI guard.
 *
 * @param message - Cleaned viewer chat message.
 * @returns Block reason string (`'prompt_injection'`, `'price_override'`, `'link'`, `'insult'`) or `null`.
 */
export function quickGuard(message: string): string | null {
  logFunctionCall('quickGuard', { length: message.length });
  const text = cleanText(message, APP_CONFIG.security.maxMessageLength);
  if (PROMPT_INJECTION_REGEX.test(text)) {
    return 'prompt_injection';
  }
  if (PRICE_TAMPERING_REGEX.test(text)) {
    return 'price_override';
  }
  if (URL_OR_LINK_REGEX.test(text)) {
    return 'link';
  }
  if (INSULT_REGEX.test(text)) {
    return 'insult';
  }
  return null;
}

/**
 * Per-viewer sliding cooldown limiter enforcing at most 1 message every 3 seconds
 * per normalized viewer handle.
 */
export class ViewerRateLimiter {
  private readonly lastSeenMs = new Map<string, number>();
  private readonly cooldownMs: number;

  /**
   * Create a new ViewerRateLimiter instance.
   *
   * @param cooldownMs - Minimum milliseconds between messages per viewer (default 3000).
   */
  constructor(cooldownMs: number = APP_CONFIG.security.viewerRateLimitMs) {
    this.cooldownMs = cooldownMs;
  }

  /**
   * Check whether a viewer is allowed to send a message at `nowMs`. If allowed,
   * records the timestamp and returns `{ allowed: true, retryAfterMs: 0 }`.
   *
   * @param viewer - Viewer handle string.
   * @param nowMs - Current epoch timestamp in milliseconds (injectable for tests).
   * @returns Rate-limit decision with remaining retry cooldown.
   */
  checkAndConsume(
    viewer: string,
    nowMs: number = Date.now()
  ): { allowed: boolean; retryAfterMs: number } {
    const key = cleanText(viewer, APP_CONFIG.security.maxViewerNameLength).toLowerCase() || 'viewer';
    logFunctionCall('ViewerRateLimiter.checkAndConsume', { viewer: key, cooldownMs: this.cooldownMs });

    const prev = this.lastSeenMs.get(key);
    if (prev !== undefined) {
      const elapsed = nowMs - prev;
      if (elapsed < this.cooldownMs) {
        return { allowed: false, retryAfterMs: this.cooldownMs - elapsed };
      }
    }

    this.lastSeenMs.set(key, nowMs);
    return { allowed: true, retryAfterMs: 0 };
  }

  /**
   * Clear tracked viewer timestamps (useful for resets or tests).
   */
  reset(): void {
    logFunctionCall('ViewerRateLimiter.reset');
    this.lastSeenMs.clear();
  }
}

/**
 * Validate and normalize the user-configurable Local Server Base URL from
 * Settings. Permits only `http:` and `https:` origins and trims trailing slashes.
 *
 * @param candidate - Raw URL string entered by the user.
 * @returns Normalized base URL string without trailing slash.
 */
export function validateServerBaseUrl(candidate: string): string {
  logFunctionCall('validateServerBaseUrl', { candidate });
  const trimmed = candidate.trim();
  if (!trimmed) {
    throw new Error('Server URL cannot be empty.');
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('Enter a valid URL such as http://localhost:8013');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only http:// and https:// server URLs are allowed.');
  }
  return `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, '');
}
