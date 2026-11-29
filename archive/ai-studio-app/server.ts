/**
 * Full-Stack Express + Vite Server Entry Point for Co-Host
 *
 * Feature Overview:
 * Hosts the Co-Host smart broadcast host panel SPA and server-side API routes
 * on port 3000:
 * - `/api/gemini/*` — Gemini guard, scene-graph Q&A, web synthesis, audio
 *   description scripting, and Auto Co-Host camera recognition.
 * - `/api/partners/*` — Server-side Tavily, ClickHouse Cloud, Gradium TTS, and
 *   harmless partner health probes reading AI Studio secrets from `process.env`.
 * Runs Vite in middleware mode during development and serves `dist/` in
 * production. Keeps all API secrets strictly on the server process so zero
 * credentials ever reach browser code.
 *
 * Use Cases:
 * - Powering Gemini and partner integrations under one origin with secret isolation.
 * - Supporting both `npm run dev` (`tsx server.ts`) and production deploys.
 */

import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import helmet from 'helmet';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { initClickHouseOnStartup } from './src/server/clickhouseService.ts';
import { createGeminiRouter } from './src/server/geminiRoutes.ts';
import { createObsRelayRouter } from './src/server/obsRelayService.ts';
import { createPartnerRouter } from './src/server/partnerRoutes.ts';
import { logFunctionCall } from './src/utils/logger.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/**
 * Read a CLI flag value (e.g. `--port 3000` or `--port=3000`) from `process.argv`.
 *
 * @param flagName - Flag name without leading dashes.
 * @returns Flag string value if provided, otherwise undefined.
 */
function readCliArg(flagName: string): string | undefined {
  const args = process.argv.slice(2);
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === `--${flagName}` && i + 1 < args.length) {
      return args[i + 1];
    }
    if (arg.startsWith(`--${flagName}=`)) {
      return arg.slice(flagName.length + 3);
    }
  }
  return undefined;
}

/**
 * Bootstrap and start the Co-Host Express server on port 3000 (dev) or PORT (prod).
 */
async function startServer(): Promise<void> {
  const isProd = process.env.NODE_ENV === 'production';
  logFunctionCall('startServer', { nodeEnv: process.env.NODE_ENV ?? 'development' });

  const app = express();
  const cliPort = readCliArg('port');
  const port = Number(cliPort ?? (isProd ? (process.env.PORT ?? 3000) : 3000));
  const host = readCliArg('host') ?? process.env.HOST ?? '0.0.0.0';

  app.use(helmet());

  // Allow up to 12 MB JSON bodies to handle webcam frame captures safely.
  app.use(express.json({ limit: '12mb' }));

  // Mount server-side Gemini, partner secret endpoints, and built-in OBS Browser Source relay.
  app.use('/api/gemini', createGeminiRouter());
  app.use('/api/partners', createPartnerRouter());
  app.use(createObsRelayRouter());

  // Lightweight health endpoint.
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, app: 'Co-Host Studio' });
  });

  // Serve SECURITY.md cleanly for the Credits / Aikido link.
  app.get('/SECURITY.md', (_req, res) => {
    const secPath = path.resolve(__dirname, 'SECURITY.md');
    if (fs.existsSync(secPath)) {
      res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
      res.sendFile(secPath);
      return;
    }
    res.status(404).type('text/plain').send('SECURITY.md not found.');
  });

  // Ensure ClickHouse tables exist on startup when credentials are configured.
  void initClickHouseOnStartup();

  const distDir = path.resolve(__dirname, 'dist');

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        hmr: false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(port, host, () => {
    console.info(`[CoHost] Server listening on http://${host}:${port}`);
  });
}

process.on('unhandledRejection', (reason) => {
  console.error('[CoHost] Unhandled promise rejection:', reason);
});

startServer().catch((err) => {
  console.error('[CoHost] Failed to start server:', err);
  process.exit(1);
});
