/**
 * Server-Side Tavily Web Fact-Checking Service for Co-Host
 *
 * Feature Overview:
 * Executes Tavily web search strictly on the Express server using
 * `process.env.TAVILY_API_KEY` so the secret never reaches browser code or
 * client logs. Calls `POST https://api.tavily.com/search` with
 * `{ query, max_results: 5, search_depth: "basic" }` and returns clean
 * `[{ title, url, content }]` snippets. Also exposes a harmless 1-result health
 * check for the Settings partner status row.
 *
 * Use Cases:
 * - Verifying unknown product specs when Gemini sets `needsWebCheck: true`.
 * - Supplying real source URLs so Co-Host only displays a "Verified" badge
 *   when a cited domain supports the answer.
 * - Testing live Tavily connectivity from the Settings panel without exposing keys.
 */

import type { PartnerHealthItem, TavilySearchResult } from '../types/cohost';
import { logFunctionCall } from '../utils/logger.ts';

const TAVILY_ENDPOINT = 'https://api.tavily.com/search';

/**
 * Determine whether `TAVILY_API_KEY` is configured in the server environment.
 *
 * @returns True when a non-empty Tavily key is present.
 */
export function isTavilyConfigured(): boolean {
  const key = process.env.TAVILY_API_KEY?.trim() ?? '';
  return key.length > 0;
}

/**
 * Search the web via Tavily from the server using `process.env.TAVILY_API_KEY`.
 *
 * @param query - Search query string (capped at 400 characters).
 * @param maxResults - Maximum number of search results (default 5).
 * @returns Structured result indicating whether server Tavily ran and the results list.
 */
export async function searchTavilyServer(
  query: string,
  maxResults = 5
): Promise<{ configured: boolean; results: TavilySearchResult[]; error?: string }> {
  const cleanQuery = query.trim().slice(0, 400);
  logFunctionCall('searchTavilyServer', { queryLength: cleanQuery.length, maxResults });

  const apiKey = process.env.TAVILY_API_KEY?.trim();
  if (!apiKey) {
    return { configured: false, results: [] };
  }
  if (!cleanQuery) {
    return { configured: true, results: [] };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20_000);
  try {
    const response = await fetch(TAVILY_ENDPOINT, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        query: cleanQuery,
        max_results: Math.max(1, Math.min(5, maxResults)),
        search_depth: 'basic',
      }),
      signal: controller.signal,
    });

    if (!response.ok) {
      return {
        configured: true,
        results: [],
        error: `Tavily returned HTTP ${response.status}`,
      };
    }

    const json = (await response.json()) as {
      results?: Array<{ title?: string; url?: string; content?: string }>;
    };

    const results: TavilySearchResult[] = Array.isArray(json.results)
      ? json.results.map((item) => ({
          title: String(item.title ?? '').slice(0, 200),
          url: String(item.url ?? '').slice(0, 400),
          content: String(item.content ?? '').slice(0, 600),
        }))
      : [];

    return { configured: true, results };
  } catch (err) {
    return {
      configured: true,
      results: [],
      error: err instanceof Error ? err.message : 'Tavily request failed',
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Run a harmless 1-result Tavily probe for the Settings partner status row.
 * Never returns or logs the secret key.
 *
 * @returns `PartnerHealthItem` summarizing live Tavily reachability.
 */
export async function checkTavilyHealth(): Promise<PartnerHealthItem> {
  logFunctionCall('checkTavilyHealth');
  if (!isTavilyConfigured()) {
    return {
      ok: false,
      mode: 'local fallback',
      detail: 'TAVILY_API_KEY not set in AI Studio secrets (falls back to local server).',
    };
  }
  const probe = await searchTavilyServer('leather backpack care', 1);
  if (probe.error) {
    return {
      ok: false,
      mode: 'error',
      detail: probe.error,
    };
  }
  return {
    ok: true,
    mode: 'server secret',
    detail: `Connected (${probe.results.length} test result).`,
  };
}
