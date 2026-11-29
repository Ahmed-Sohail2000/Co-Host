/**
 * Server-Side Partner API Router for Co-Host (Tavily, ClickHouse, Gradium, Health)
 *
 * Feature Overview:
 * Exposes same-origin Express routes under `/api/partners/*` so AI Studio
 * secrets (`GEMINI_API_KEY`, `TAVILY_API_KEY`, `GRADIUM_API_KEY`,
 * `CLICKHOUSE_URL`, `CLICKHOUSE_USER`, `CLICKHOUSE_PASSWORD`) are used
 * exclusively on the server and NEVER sent to the browser:
 * - `GET  /api/partners/status` — Harmless live test calls for Gemini, Tavily,
 *   Gradium, and ClickHouse for the Settings partner status row.
 * - `GET  /api/partners/search?q=...` — Server-side Tavily web search.
 * - `POST /api/partners/event` — Server-side ClickHouse event ingestion.
 * - `GET  /api/partners/stats` — Server-side ClickHouse stats (`docs/CLICKHOUSE.md`).
 * - `POST /api/partners/tts` — Server-side `gradiumTTS(text, lang)` endpoint.
 *
 * Use Cases:
 * - Running Tavily, ClickHouse, and Gradium directly from AI Studio secrets
 *   while keeping zero credentials in client bundles.
 * - Providing one-click live health checks in Settings.
 */

import express, { type Request, type Response, type Router } from 'express';
import { APP_CONFIG } from '../config/appConfig.ts';
import { cleanText } from '../services/chatSecurity.ts';
import type { PartnerHealthItem, SupportedLang } from '../types/cohost';
import { logFunctionCall } from '../utils/logger.ts';
import { auditProjectWorkspace, scanFileContent } from './aikidoScanner.ts';
import {
  checkClickHouseHealth,
  fetchClickHouseInventory,
  fetchClickHouseOverview,
  fetchClickHouseStats,
  insertClickHouseEvent,
  upsertClickHouseProducts,
} from './clickhouseService.ts';
import {
  checkF13EspressoHealth,
  drawWithEspressoServer,
  F13UnsupportedRequestError,
  isF13EspressoConfigured,
} from './f13EspressoService.ts';
import { curateF13PromptWithGemini } from './f13PromptCurator.ts';
import { getGeminiClient } from './geminiClient.ts';
import { checkGradiumHealth, gradiumTTS } from './gradiumTts.ts';
import { checkTavilyHealth, searchTavilyServer } from './tavilyService.ts';
import { pollYouTubeLiveChat } from './youtubeChatService.ts';

/**
 * Run a harmless metadata check against the configured Gemini model to confirm
 * `GEMINI_API_KEY` is present and valid without exposing the key value.
 *
 * @returns `PartnerHealthItem` for Gemini.
 */
async function checkGeminiHealth(): Promise<PartnerHealthItem> {
  logFunctionCall('checkGeminiHealth');
  try {
    const ai = getGeminiClient();
    await ai.models.get({ model: APP_CONFIG.gemini.model });
    return {
      ok: true,
      mode: APP_CONFIG.gemini.model,
      detail: `Connected (${APP_CONFIG.gemini.model}).`,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Gemini check failed';
    return {
      ok: false,
      mode: 'unavailable',
      detail: msg.slice(0, 140),
    };
  }
}

/**
 * Build and return the Express router for `/api/partners/*`.
 *
 * @returns Configured Express Router.
 */
export function createPartnerRouter(): Router {
  logFunctionCall('createPartnerRouter');
  const router = express.Router();

  /**
   * GET /api/partners/status
   * Runs harmless test calls for Gemini, Tavily, Gradium, and ClickHouse.
   */
  router.get('/status', async (_req: Request, res: Response) => {
    logFunctionCall('GET /api/partners/status');
    const [gemini, f13Cloud, tavily, gradium, clickhouse] = await Promise.all([
      checkGeminiHealth(),
      checkF13EspressoHealth(),
      checkTavilyHealth(),
      checkGradiumHealth(),
      checkClickHouseHealth(),
    ]);
    const audit = auditProjectWorkspace(process.cwd());
    const aikido: PartnerHealthItem = {
      ok: audit.status === 'pass',
      mode: `${audit.filesScanned} files scanned`,
      detail:
        audit.status === 'pass'
          ? `Aikido security audit passed (${audit.filesScanned} files, 0 findings, lockfile verified).`
          : `${audit.findings.length} security finding(s) require attention.`,
    };

    res.json({ gemini, f13: f13Cloud, tavily, gradium, clickhouse, aikido });
  });

  /**
   * GET /api/partners/f13/health
   * Verifies server-side ESPRESSO_API_KEY via F13 Espresso GET /v1/models.
   */
  router.get('/f13/health', async (_req: Request, res: Response) => {
    logFunctionCall('GET /api/partners/f13/health');
    const health = await checkF13EspressoHealth();
    res.json({ configured: isF13EspressoConfigured(), ...health });
  });

  /**
   * GET /api/partners/f13/test
   * Explicit diagnostic endpoint for the Settings "Test F13" button returning
   * the exact HTTP status code and actionable error/success message.
   */
  router.get('/f13/test', async (_req: Request, res: Response) => {
    logFunctionCall('GET /api/partners/f13/test');
    const configured = isF13EspressoConfigured();
    if (!configured) {
      res.status(200).json({
        ok: false,
        configured: false,
        httpStatus: 503,
        detail:
          'HTTP 503 — ESPRESSO_API_KEY is not set in server environment secrets. Add ESPRESSO_API_KEY or configure a reachable F13 proxy URL.',
      });
      return;
    }
    const health = await checkF13EspressoHealth();
    const statusMatch = health.detail.match(/HTTP\s+(\d{3})/i);
    const httpStatus = health.ok ? 200 : statusMatch ? Number(statusMatch[1]) : 502;
    res.status(200).json({
      ok: health.ok,
      configured: true,
      httpStatus,
      detail: health.ok ? `HTTP 200 — ${health.detail}` : health.detail,
    });
  });

  /**
   * POST /api/partners/f13/draw
   * Direct server-side F13 Espresso SVG generator (text, reference image,
   * 55 languages, labels:true, and photo:true by default). On HTTP 422
   * (`unsupported_request`), asks Gemini to rephrase the visual prompt once.
   */
  router.post('/f13/draw', async (req: Request, res: Response) => {
    const request = cleanText(req.body?.request || req.body?.prompt, APP_CONFIG.f13Espresso.maxRequestChars);
    const language = cleanText(req.body?.language, 16) || 'en';
    const labels = req.body?.labels !== false;
    const photo = req.body?.photo !== false;
    const imageDataUrl =
      typeof req.body?.imageDataUrl === 'string'
        ? req.body.imageDataUrl
        : typeof req.body?.image === 'string'
          ? req.body.image
          : undefined;

    logFunctionCall('POST /api/partners/f13/draw', {
      language,
      labels,
      photo,
      hasImage: Boolean(imageDataUrl),
      promptLength: request.length,
    });

    if (!isF13EspressoConfigured()) {
      res.status(503).json({
        configured: false,
        error: 'ESPRESSO_API_KEY is not configured on the server; fall back to local server :8013.',
      });
      return;
    }

    try {
      const result = await drawWithEspressoServer({
        request,
        labels,
        language,
        photo,
        imageDataUrl,
      });
      res.json(result);
    } catch (err) {
      if (err instanceof F13UnsupportedRequestError) {
        try {
          const rephrased = await curateF13PromptWithGemini({
            productName: request.slice(0, 80),
            idea: `Rephrase as a clear, concrete, visually drawable labelled product diagram: ${request}`,
            facts: [],
            language,
            kind: 'diagram',
            photo,
            imageDataUrl,
          });
          const retryResult = await drawWithEspressoServer({
            request: rephrased.prompt,
            labels,
            language,
            photo,
            imageDataUrl,
          });
          res.json(retryResult);
          return;
        } catch (retryErr) {
          const retryMsg =
            retryErr instanceof Error ? retryErr.message : 'F13 Espresso retry after Gemini rephrase failed.';
          res.status(422).json({ error: retryMsg });
          return;
        }
      }
      const message = err instanceof Error ? err.message : 'F13 Espresso request failed.';
      res.status(502).json({ configured: true, error: message });
    }
  });

  /**
   * GET /api/partners/inventory
   * Returns deduplicated product inventory rows from ClickHouse `cohost_products`.
   */
  router.get('/inventory', async (_req: Request, res: Response) => {
    logFunctionCall('GET /api/partners/inventory');
    const out = await fetchClickHouseInventory();
    res.json(out);
  });

  /**
   * POST /api/partners/inventory
   * Syncs seller product catalog items into ClickHouse `cohost_products`.
   */
  router.post('/inventory', async (req: Request, res: Response) => {
    const list = Array.isArray(req.body?.products)
      ? req.body.products
      : req.body?.product
        ? [req.body.product]
        : [];
    logFunctionCall('POST /api/partners/inventory', { count: list.length });
    const out = await upsertClickHouseProducts(list);
    res.json(out);
  });

  /**
   * GET /api/partners/search?q=...
   * Server-side Tavily web search using `process.env.TAVILY_API_KEY`.
   */
  router.get('/search', async (req: Request, res: Response) => {
    const q = cleanText(req.query.q, 400);
    logFunctionCall('GET /api/partners/search', { queryLength: q.length });
    const out = await searchTavilyServer(q, 5);
    res.json(out);
  });

  /**
   * POST /api/partners/event
   * Server-side ClickHouse event insert (or in-memory store if unconfigured).
   */
  router.post('/event', async (req: Request, res: Response) => {
    logFunctionCall('POST /api/partners/event', {
      kind: req.body?.kind ?? 'question',
      product_id: req.body?.product_id ?? '',
    });
    const out = await insertClickHouseEvent(req.body ?? {});
    res.json(out);
  });

  /**
   * GET /api/partners/stats
   * Server-side ClickHouse stats (`docs/CLICKHOUSE.md` query) or memory fallback.
   */
  router.get('/stats', async (_req: Request, res: Response) => {
    logFunctionCall('GET /api/partners/stats');
    const out = await fetchClickHouseStats();
    res.json(out);
  });

  /**
   * POST /api/partners/tts
   * Server-side Gradium TTS wrapper; returns audio bytes when wired, or 501
   * until Gradium workshop docs are supplied so browser speechSynthesis runs.
   */
  router.post('/tts', async (req: Request, res: Response) => {
    const text = cleanText(req.body?.text, 500);
    const lang = (cleanText(req.body?.lang, 8) || 'en') as SupportedLang;
    logFunctionCall('POST /api/partners/tts', { textLength: text.length, lang });

    if (!text) {
      res.status(400).json({ error: 'text is required.' });
      return;
    }

    const result = await gradiumTTS(text, lang);
    if (result.ok && result.audioBuffer) {
      res.setHeader('Content-Type', result.contentType || 'audio/wav');
      res.send(result.audioBuffer);
      return;
    }

    res.status(501).json({
      error: result.reason || 'Gradium TTS not wired yet.',
      configured: result.configured,
    });
  });

  /**
   * GET /api/partners/clickhouse-overview
   * Live ClickHouse cohost_events table structure, kind counts, and recent rows.
   */
  router.get('/clickhouse-overview', async (_req: Request, res: Response) => {
    logFunctionCall('GET /api/partners/clickhouse-overview');
    const overview = await fetchClickHouseOverview();
    res.json(overview);
  });

  /**
   * GET /api/partners/security/audit
   * Runs live Aikido-style static security checks across project source files.
   */
  router.get('/security/audit', (_req: Request, res: Response) => {
    logFunctionCall('GET /api/partners/security/audit');
    const report = auditProjectWorkspace(process.cwd());
    res.json(report);
  });

  /**
   * POST /api/partners/security/scan
   * Scans an uploaded or pasted SVG/code file for XSS, secrets, and unsafe sinks.
   */
  router.post('/security/scan', (req: Request, res: Response) => {
    const filename = cleanText(req.body?.filename, 140) || 'uploaded.svg';
    const content = typeof req.body?.content === 'string' ? req.body.content : '';
    logFunctionCall('POST /api/partners/security/scan', {
      filename,
      bytes: content.length,
    });
    if (!content.trim()) {
      res.status(400).json({ error: 'File content is required to run security scan.' });
      return;
    }
    const report = scanFileContent(filename, content);
    res.json(report);
  });

  /**
   * GET /api/partners/youtube-chat?videoId=...&liveChatId=...&pageToken=...
   * Polls YouTube Live Chat API server-side behind `process.env.YOUTUBE_API_KEY`.
   */
  router.get('/youtube-chat', async (req: Request, res: Response) => {
    const liveChatId = cleanText(req.query.liveChatId, 200);
    const videoId = cleanText(req.query.videoId, 200);
    const pageToken = cleanText(req.query.pageToken, 200);
    logFunctionCall('GET /api/partners/youtube-chat', {
      hasLiveChatId: Boolean(liveChatId),
      hasVideoId: Boolean(videoId),
    });
    const out = await pollYouTubeLiveChat({ liveChatId, videoId, pageToken });
    res.json(out);
  });

  return router;
}
