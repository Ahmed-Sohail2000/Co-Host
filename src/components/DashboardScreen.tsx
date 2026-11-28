/**
 * Live Seller Analytics Dashboard & F13 Chart Screen for Co-Host
 *
 * Feature Overview:
 * Polls `GET /api/stats` on the local Co-Host server (ClickHouse) every 3
 * seconds and visualizes the most-asked product parts with crisp tabular
 * numerals and proportional horizontal bars. Falls back cleanly to local
 * session counts when the local server is offline so the seller still sees live
 * feedback during standalone testing. Includes a "Draw with F13" button that
 * sends `"bar chart of the parts viewers asked about most: <label n, ...>"` to
 * `POST /api/draw`, sanitizes the returned SVG, and renders it inline.
 *
 * Use Cases:
 * - Demonstrating ClickHouse real-time event aggregation during the live stream.
 * - Demonstrating F13 Espresso's chart-generation capability on live viewer data.
 */

import { BarChart3, Loader2, RefreshCw, Sparkles } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { APP_CONFIG } from '../config/appConfig';
import { drawWithF13 } from '../services/localServerClient';
import { fetchStatsWithFallback, type StatsSourceKind } from '../services/partnerApiClient';
import { sanitizeSvgToElement } from '../services/svgSanitizer';
import type { Product, StatsRow } from '../types/cohost';
import { logFunctionCall } from '../utils/logger';

interface DashboardScreenProps {
  serverBaseUrl: string;
  products: Product[];
  localQuestionStats: StatsRow[];
  sessionCounters: {
    questions: number;
    highlights: number;
    blocked: number;
    audioDescriptions: number;
  };
}

/**
 * Render the Dashboard analytics screen with 3-second ClickHouse polling and
 * F13 bar-chart generation.
 *
 * @param props - Server URL, products, local fallback stats, and session counters.
 * @returns Dashboard layout.
 */
export function DashboardScreen({
  serverBaseUrl,
  products,
  localQuestionStats,
  sessionCounters,
}: DashboardScreenProps) {
  const [serverRows, setServerRows] = useState<StatsRow[]>([]);
  const [dataSource, setDataSource] = useState<StatsSourceKind>('memory');
  const [lastUpdated, setLastUpdated] = useState<string>('');
  const [chartSvg, setChartSvg] = useState<string>('');
  const [isDrawingChart, setIsDrawingChart] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [chartError, setChartError] = useState<string | null>(null);
  const chartHostRef = useRef<HTMLDivElement | null>(null);

  const pollStats = useCallback(async () => {
    try {
      const res = await fetchStatsWithFallback(serverBaseUrl);
      setServerRows(res.rows);
      setDataSource(res.source);
      setLastUpdated(new Date().toLocaleTimeString([], { hour12: false }));
    } catch {
      setDataSource('memory');
    }
  }, [serverBaseUrl]);

  useEffect(() => {
    void pollStats();
    const timer = window.setInterval(() => {
      void pollStats();
    }, APP_CONFIG.dashboard.pollIntervalMs);
    return () => window.clearInterval(timer);
  }, [pollStats]);

  // Mount sanitized F13 bar chart SVG safely into DOM.
  useEffect(() => {
    const host = chartHostRef.current;
    if (!host) {
      return;
    }
    host.replaceChildren();
    if (!chartSvg) {
      return;
    }
    try {
      const el = sanitizeSvgToElement(chartSvg);
      el.setAttribute('class', 'block h-auto w-full');
      host.appendChild(el);
    } catch {
      setChartError('Could not render returned F13 chart SVG.');
    }
  }, [chartSvg]);

  const activeRows = useMemo(() => {
    const source =
      dataSource === 'clickhouse' || dataSource === 'local-server'
        ? serverRows
        : serverRows.length > 0
          ? serverRows
          : localQuestionStats;
    return [...source]
      .filter((r) => r.n > 0)
      .sort((a, b) => b.n - a.n)
      .slice(0, APP_CONFIG.dashboard.maxChartBars);
  }, [dataSource, serverRows, localQuestionStats]);

  const maxCount = useMemo(
    () => Math.max(1, ...activeRows.map((r) => r.n)),
    [activeRows]
  );

  const productNameById = useMemo(() => {
    const map = new Map<string, string>();
    products.forEach((p) => map.set(p.id, p.name));
    return map;
  }, [products]);

  const handleDrawF13Chart = async () => {
    logFunctionCall('DashboardScreen.handleDrawF13Chart', { rowCount: activeRows.length });
    setChartError(null);
    if (activeRows.length === 0) {
      setChartError('Ask a few viewer questions on the Live screen first so there is data to plot.');
      return;
    }

    const summaryPairs = activeRows
      .slice(0, 6)
      .map((row) => `${row.label || 'General'} ${row.n}`)
      .join(', ');
    const prompt = `bar chart of the parts viewers asked about most: ${summaryPairs}`;

    setIsDrawingChart(true);
    setElapsedSec(0);
    try {
      const res = await drawWithF13(
        serverBaseUrl,
        { request: prompt },
        (sec) => setElapsedSec(sec)
      );
      setChartSvg(res.svg);
    } catch (err) {
      setChartError(
        err instanceof Error
          ? err.message
          : 'Could not reach F13 proxy at your configured server URL.'
      );
    } finally {
      setIsDrawingChart(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-950 dark:text-white">
            Viewer analytics
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Polls ClickHouse (<span className="font-mono-tabular">/api/partners/stats</span>) every 3 seconds.{' '}
            <span>
              Source:{' '}
              <strong className="font-semibold text-slate-900 dark:text-slate-100">
                {dataSource === 'clickhouse'
                  ? `ClickHouse Cloud (${lastUpdated || 'live'})`
                  : dataSource === 'local-server'
                    ? `Local server (${lastUpdated || 'live'})`
                    : `In-memory fallback (${lastUpdated || 'session'})`}
              </strong>
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void pollStats()}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-800 whitespace-nowrap transition-colors hover:bg-slate-50 cursor-pointer dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <RefreshCw className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Refresh</span>
          </button>

          <button
            type="button"
            onClick={handleDrawF13Chart}
            disabled={isDrawingChart || activeRows.length === 0}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white whitespace-nowrap transition-colors hover:bg-blue-700 disabled:opacity-50 cursor-pointer"
          >
            {isDrawingChart ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin shrink-0" aria-hidden="true" />
                <span className="tabular-nums">Drawing chart… {elapsedSec}s</span>
              </>
            ) : (
              <>
                <Sparkles className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Draw with F13</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Session KPI Strip */}
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-xs font-medium text-slate-600 dark:text-slate-400">
            Questions answered
          </p>
          <p className="font-mono-tabular mt-1 text-2xl font-bold text-slate-950 dark:text-white">
            {sessionCounters.questions}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-xs font-medium text-slate-600 dark:text-slate-400">
            Part highlights
          </p>
          <p className="font-mono-tabular mt-1 text-2xl font-bold text-slate-950 dark:text-white">
            {sessionCounters.highlights}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-xs font-medium text-slate-600 dark:text-slate-400">
            Attacks blocked
          </p>
          <p className="font-mono-tabular mt-1 text-2xl font-bold text-red-600 dark:text-red-400">
            {sessionCounters.blocked}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-xs font-medium text-slate-600 dark:text-slate-400">
            Audio descriptions
          </p>
          <p className="font-mono-tabular mt-1 text-2xl font-bold text-slate-950 dark:text-white">
            {sessionCounters.audioDescriptions}
          </p>
        </div>
      </div>

      {/* Main Analytics Split */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <section
          aria-label="Most asked product parts"
          className="rounded-xl border border-slate-200 bg-white p-5 lg:col-span-7 dark:border-slate-800 dark:bg-slate-900"
        >
          <div className="flex items-center justify-between border-b border-slate-200 pb-3 dark:border-slate-800">
            <h2 className="font-display text-base font-semibold text-slate-950 dark:text-white">
              Most-asked parts
            </h2>
            <span className="font-mono-tabular text-xs text-slate-500 dark:text-slate-400">
              {activeRows.length} tracked
            </span>
          </div>

          {activeRows.length === 0 ? (
            <div className="flex min-h-[220px] flex-col items-center justify-center text-center">
              <BarChart3 className="h-8 w-8 text-slate-400" aria-hidden="true" />
              <p className="mt-3 text-sm font-medium text-slate-900 dark:text-slate-100">
                No viewer questions recorded yet
              </p>
              <p className="mt-1 max-w-sm text-xs text-slate-600 dark:text-slate-400">
                Send questions or run Demo chat on the Live screen to see live ClickHouse bars populate automatically.
              </p>
            </div>
          ) : (
            <div data-testid="stats-bars" className="mt-4 space-y-3.5">
              {activeRows.map((row) => {
                const widthPct = Math.max(6, Math.round((row.n / maxCount) * 100));
                const prodLabel = productNameById.get(row.product_id) || row.product_id;
                return (
                  <div
                    key={`${row.product_id}-${row.label}`}
                    className="grid grid-cols-1 gap-1.5 sm:grid-cols-[210px_1fr_44px] sm:items-center sm:gap-3"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-slate-950 dark:text-white">
                        {row.label || 'General question'}
                      </p>
                      <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                        {prodLabel}
                      </p>
                    </div>
                    <div className="h-3.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                      <div
                        className="h-full rounded-full bg-blue-600 transition-all duration-300 dark:bg-blue-500"
                        style={{ width: `${widthPct}%` }}
                      />
                    </div>
                    <div className="font-mono-tabular text-right text-sm font-semibold text-slate-950 dark:text-white">
                      {row.n}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <section
          aria-label="F13 generated chart"
          className="rounded-xl border border-slate-200 bg-white p-5 lg:col-span-5 dark:border-slate-800 dark:bg-slate-900"
        >
          <div className="border-b border-slate-200 pb-3 dark:border-slate-800">
            <h2 className="font-display text-base font-semibold text-slate-950 dark:text-white">
              F13 vector chart
            </h2>
            <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
              Generated directly from live viewer counts via <span className="font-mono-tabular">POST /api/draw</span>.
            </p>
          </div>

          {chartError && (
            <p role="alert" className="mt-3 text-xs font-medium text-red-600 dark:text-red-400">
              {chartError}
            </p>
          )}

          {chartSvg ? (
            <div className="mt-4 overflow-hidden rounded-lg border border-slate-200 bg-white p-3 dark:border-slate-700">
              <div ref={chartHostRef} data-testid="f13-chart-host" />
            </div>
          ) : (
            <div className="mt-4 flex min-h-[200px] items-center justify-center rounded-lg border border-dashed border-slate-300 bg-slate-50 px-5 text-center text-xs text-slate-600 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-400">
              Click &ldquo;Draw with F13&rdquo; once questions are logged to render an F13 Espresso SVG bar chart here.
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
