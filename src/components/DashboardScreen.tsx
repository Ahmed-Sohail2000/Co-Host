/**
 * Interactive Visual Analytics & ClickHouse Database Structure Dashboard
 *
 * Feature Overview:
 * Dark-glass broadcast analytics dashboard fed live from ClickHouse Cloud
 * (`cohost_events`) every 3 seconds:
 * - Four tabular-numeral KPI cards (`Total Events`, `Questions`, `Highlights`,
 *   `Blocked`).
 * - Interactive **Product Filter Tabs** controlling the Top SVG Parts bar chart
 *   with electric teal `#19E3C4` bars.
 * - Interactive **Event Mix Donut SVG** paired with a tabbed **F13 Vector Chart**
 *   generator (`POST /api/draw`).
 * - Interactive **ClickHouse Database Inspector** toggling between the live
 *   `cohost_events` `MergeTree` **Schema** (`DESCRIBE TABLE`) and latest
 *   live **Streaming Rows**.
 *
 * Use Cases:
 * - Reviewing real-time ClickHouse engagement metrics and table schema mid-show.
 * - Generating an F13 vector chart directly from live ClickHouse part counts.
 */

import {
  BarChart3,
  Database,
  Loader2,
  RefreshCw,
  Sparkles,
  Table2,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { APP_CONFIG } from '../config/appConfig';
import { drawWithF13 } from '../services/localServerClient';
import {
  fetchClickHouseOverviewClient,
  fetchStatsWithFallback,
  type StatsSourceKind,
} from '../services/partnerApiClient';
import { sanitizeSvgToElement } from '../services/svgSanitizer';
import type { ClickHouseOverview, EventKind, Product, StatsRow } from '../types/cohost';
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

const KIND_STYLE: Record<EventKind, { label: string; color: string }> = {
  question: { label: 'Questions', color: '#19E3C4' },
  highlight: { label: 'Highlights', color: '#FFB020' },
  audio_description: { label: 'Audio Tours', color: '#38BDF8' },
  blocked: { label: 'Blocked', color: '#FF4D5E' },
};

/**
 * Render an interactive SVG donut chart showing ClickHouse event-kind proportions.
 *
 * @param props - Counts per `EventKind`.
 * @returns Donut chart SVG + legend.
 */
function EventMixDonut({ counts }: { counts: Record<EventKind, number> }) {
  const entries = (Object.keys(KIND_STYLE) as EventKind[]).map((k) => ({
    kind: k,
    label: KIND_STYLE[k].label,
    color: KIND_STYLE[k].color,
    value: counts[k] ?? 0,
  }));
  const total = entries.reduce((sum, e) => sum + e.value, 0);
  const radius = 56;
  const circumference = 2 * Math.PI * radius;

  let offset = 0;

  return (
    <div className="flex flex-col items-center gap-4 sm:flex-row sm:justify-around">
      <div className="relative h-40 w-40 shrink-0">
        <svg viewBox="0 0 150 150" className="h-full w-full -rotate-90">
          <circle
            cx="75"
            cy="75"
            r={radius}
            fill="none"
            stroke="rgba(255,255,255,0.08)"
            strokeWidth="18"
          />
          {total > 0 &&
            entries.map((item) => {
              if (item.value <= 0) return null;
              const segLen = (item.value / total) * circumference;
              const currentOffset = offset;
              offset += segLen;
              return (
                <circle
                  key={item.kind}
                  cx="75"
                  cy="75"
                  r={radius}
                  fill="none"
                  stroke={item.color}
                  strokeWidth="18"
                  strokeDasharray={`${segLen} ${circumference - segLen}`}
                  strokeDashoffset={-currentOffset}
                />
              );
            })}
        </svg>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
          <span className="font-mono-tabular text-2xl font-bold text-white">{total}</span>
          <span className="text-[11px] font-medium text-slate-400">events</span>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-x-5 gap-y-2.5 sm:grid-cols-1">
        {entries.map((item) => (
          <div key={item.kind} className="flex items-center justify-between gap-4 text-xs">
            <div className="flex items-center gap-2">
              <span
                className="h-2.5 w-2.5 shrink-0 rounded-sm"
                style={{ backgroundColor: item.color }}
                aria-hidden="true"
              />
              <span className="font-medium text-slate-300">{item.label}</span>
            </div>
            <span className="font-mono-tabular font-bold text-white">{item.value}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * Render the dark-glass visual Analytics & ClickHouse Database Dashboard.
 *
 * @param props - Server URL, products, fallback stats, and session counters.
 * @returns Visual analytics dashboard.
 */
export function DashboardScreen({
  serverBaseUrl,
  products,
  localQuestionStats,
  sessionCounters,
}: DashboardScreenProps) {
  const [serverRows, setServerRows] = useState<StatsRow[]>([]);
  const [dataSource, setDataSource] = useState<StatsSourceKind>('memory');
  const [overview, setOverview] = useState<ClickHouseOverview | null>(null);
  const [selectedProductId, setSelectedProductId] = useState<string>('all');
  const [rightPanelTab, setRightPanelTab] = useState<'mix' | 'f13'>('mix');
  const [dbTab, setDbTab] = useState<'schema' | 'rows'>('schema');

  const [chartSvg, setChartSvg] = useState('');
  const [isDrawingChart, setIsDrawingChart] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [chartError, setChartError] = useState<string | null>(null);
  const chartHostRef = useRef<HTMLDivElement | null>(null);

  const pollAll = useCallback(async () => {
    try {
      const [statsRes, chOverview] = await Promise.all([
        fetchStatsWithFallback(serverBaseUrl),
        fetchClickHouseOverviewClient().catch(() => null),
      ]);
      setServerRows(statsRes.rows);
      setDataSource(statsRes.source);
      if (chOverview) setOverview(chOverview);
    } catch {
      setDataSource('memory');
    }
  }, [serverBaseUrl]);

  useEffect(() => {
    void pollAll();
    const timer = window.setInterval(() => void pollAll(), APP_CONFIG.dashboard.pollIntervalMs);
    return () => window.clearInterval(timer);
  }, [pollAll]);

  useEffect(() => {
    const host = chartHostRef.current;
    if (!host) return;
    host.replaceChildren();
    if (!chartSvg) return;
    try {
      const el = sanitizeSvgToElement(chartSvg);
      el.setAttribute('class', 'block h-auto w-full');
      host.appendChild(el);
    } catch {
      setChartError('Could not render F13 chart SVG.');
    }
  }, [chartSvg, rightPanelTab]);

  const activeRows = useMemo(() => {
    const base =
      dataSource === 'clickhouse' || dataSource === 'local-server'
        ? serverRows
        : serverRows.length > 0
          ? serverRows
          : localQuestionStats;
    const filtered =
      selectedProductId === 'all'
        ? base
        : base.filter((r) => r.product_id === selectedProductId);
    return [...filtered]
      .filter((r) => r.n > 0)
      .sort((a, b) => b.n - a.n)
      .slice(0, APP_CONFIG.dashboard.maxChartBars);
  }, [dataSource, serverRows, localQuestionStats, selectedProductId]);

  const maxCount = useMemo(() => Math.max(1, ...activeRows.map((r) => r.n)), [activeRows]);

  const productNameById = useMemo(() => {
    const map = new Map<string, string>();
    products.forEach((p) => map.set(p.id, p.name));
    return map;
  }, [products]);

  const combinedKindCounts = useMemo<Record<EventKind, number>>(() => {
    if (overview && overview.totalRows > 0) {
      return overview.kindCounts;
    }
    return {
      question: sessionCounters.questions,
      highlight: sessionCounters.highlights,
      blocked: sessionCounters.blocked,
      audio_description: sessionCounters.audioDescriptions,
    };
  }, [overview, sessionCounters]);

  const totalEvents =
    combinedKindCounts.question +
    combinedKindCounts.highlight +
    combinedKindCounts.blocked +
    combinedKindCounts.audio_description;

  const handleDrawF13Chart = async () => {
    logFunctionCall('DashboardScreen.handleDrawF13Chart', { rowCount: activeRows.length });
    setChartError(null);
    setRightPanelTab('f13');
    if (activeRows.length === 0) {
      setChartError('Log a highlight or question in Live first.');
      return;
    }

    const summaryPairs = activeRows
      .slice(0, 6)
      .map((row) => `${row.label || 'General'} ${row.n}`)
      .join(', ');
    setIsDrawingChart(true);
    setElapsedSec(0);
    try {
      const res = await drawWithF13(
        serverBaseUrl,
        { request: `bar chart of the parts viewers asked about most: ${summaryPairs}` },
        (sec) => setElapsedSec(sec)
      );
      setChartSvg(res.svg);
    } catch (err) {
      setChartError(err instanceof Error ? err.message : 'F13 server unreachable.');
    } finally {
      setIsDrawingChart(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Compact Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-white">Dashboard</h1>
          <div className="mt-0.5 flex items-center gap-2 text-xs text-slate-400">
            <span className="font-semibold text-[#19E3C4]">
              {overview?.source === 'clickhouse' || dataSource === 'clickhouse'
                ? 'ClickHouse Cloud'
                : 'Session Memory'}
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono-tabular">cohost_events</span>
            <span aria-hidden="true">·</span>
            <span>3s live sync</span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void pollAll()}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-white/12 bg-white/5 px-3 py-1.5 text-xs font-semibold text-slate-200 whitespace-nowrap hover:bg-white/10 cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Sync</span>
          </button>
          <button
            type="button"
            onClick={handleDrawF13Chart}
            disabled={isDrawingChart || activeRows.length === 0}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-[#19E3C4] px-3.5 py-1.5 text-xs font-bold text-[#07090E] whitespace-nowrap hover:bg-[#3df0d4] disabled:opacity-45 cursor-pointer"
          >
            {isDrawingChart ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                <span className="font-mono-tabular">{elapsedSec}s</span>
              </>
            ) : (
              <>
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                <span>F13 Chart</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* 4 Clean KPI Tiles */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="cohost-glass px-4 py-3.5">
          <span className="text-xs font-medium text-slate-400">Total Events</span>
          <p className="font-mono-tabular mt-1 text-2xl font-bold text-white">{totalEvents}</p>
        </div>
        <div className="cohost-glass px-4 py-3.5">
          <span className="text-xs font-medium text-slate-400">Questions</span>
          <p className="font-mono-tabular mt-1 text-2xl font-bold text-[#19E3C4]">
            {combinedKindCounts.question}
          </p>
        </div>
        <div className="cohost-glass px-4 py-3.5">
          <span className="text-xs font-medium text-slate-400">SVG Highlights</span>
          <p className="font-mono-tabular mt-1 text-2xl font-bold text-[#FFB020]">
            {combinedKindCounts.highlight}
          </p>
        </div>
        <div className="cohost-glass px-4 py-3.5">
          <span className="text-xs font-medium text-slate-400">Blocked</span>
          <p className="font-mono-tabular mt-1 text-2xl font-bold text-[#FF4D5E]">
            {combinedKindCounts.blocked}
          </p>
        </div>
      </div>

      {/* Visual Charts Row */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <section aria-label="Top SVG parts chart" className="cohost-glass p-5 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
            <h2 className="font-display text-sm font-bold text-white">Top SVG parts</h2>
            <div className="flex flex-wrap items-center gap-1 rounded-xl border border-white/10 bg-black/40 p-0.5">
              <button
                type="button"
                onClick={() => setSelectedProductId('all')}
                className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                  selectedProductId === 'all'
                    ? 'bg-[#19E3C4] text-[#07090E]'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                All
              </button>
              {products.slice(0, 3).map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setSelectedProductId(p.id)}
                  className={`max-w-[110px] truncate rounded-lg px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                    selectedProductId === p.id
                      ? 'bg-[#19E3C4] text-[#07090E]'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {p.name}
                </button>
              ))}
            </div>
          </div>

          {activeRows.length === 0 ? (
            <div className="flex min-h-[190px] flex-col items-center justify-center text-center text-xs text-slate-400">
              <BarChart3 className="h-7 w-7 text-slate-600" aria-hidden="true" />
              <p className="mt-2">Tap SVG parts or answer questions in Live to populate bars.</p>
            </div>
          ) : (
            <div data-testid="stats-bars" className="mt-4 space-y-3">
              {activeRows.map((row) => {
                const widthPct = Math.max(8, Math.round((row.n / maxCount) * 100));
                const prodLabel = productNameById.get(row.product_id) || row.product_id;
                return (
                  <div
                    key={`${row.product_id}-${row.label}`}
                    className="grid grid-cols-1 gap-1 sm:grid-cols-[180px_1fr_38px] sm:items-center sm:gap-3"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold text-white">
                        {row.label || 'General'}
                      </p>
                      <p className="truncate text-[11px] text-slate-400">{prodLabel}</p>
                    </div>
                    <div className="h-2.5 w-full overflow-hidden rounded-full bg-white/10">
                      <div
                        className="h-full rounded-full bg-[#19E3C4] transition-all duration-300"
                        style={{ width: `${widthPct}%` }}
                      />
                    </div>
                    <span className="font-mono-tabular text-right text-xs font-bold text-white">
                      {row.n}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Event Mix Donut / F13 SVG Chart */}
        <section
          aria-label="Event breakdown and F13 chart"
          className="cohost-glass p-5 lg:col-span-5"
        >
          <div className="flex items-center justify-between border-b border-white/10 pb-3">
            <h2 className="font-display text-sm font-bold text-white">
              {rightPanelTab === 'mix' ? 'Event mix' : 'F13 vector chart'}
            </h2>
            <div className="inline-flex rounded-xl border border-white/10 bg-black/40 p-0.5">
              <button
                type="button"
                onClick={() => setRightPanelTab('mix')}
                className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
                  rightPanelTab === 'mix'
                    ? 'bg-[#19E3C4] text-[#07090E]'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                Mix
              </button>
              <button
                type="button"
                onClick={() => setRightPanelTab('f13')}
                className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
                  rightPanelTab === 'f13'
                    ? 'bg-[#19E3C4] text-[#07090E]'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                F13 SVG
              </button>
            </div>
          </div>

          <div className="mt-4">
            {rightPanelTab === 'mix' ? (
              <EventMixDonut counts={combinedKindCounts} />
            ) : (
              <div>
                {chartError && (
                  <p role="alert" className="mb-2 text-xs font-medium text-[#FF4D5E]">
                    {chartError}
                  </p>
                )}
                {chartSvg ? (
                  <div className="overflow-hidden rounded-xl border border-white/15 bg-white p-2">
                    <div ref={chartHostRef} data-testid="f13-chart-host" />
                  </div>
                ) : (
                  <div className="flex min-h-[160px] items-center justify-center rounded-xl border border-dashed border-white/15 bg-black/30 px-4 text-center text-xs text-slate-400">
                    Click &ldquo;F13 Chart&rdquo; to generate a live vector bar chart.
                  </div>
                )}
              </div>
            )}
          </div>
        </section>
      </div>

      {/* ClickHouse Database Structure & Live Event Stream */}
      <section aria-label="ClickHouse database structure" className="cohost-glass p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
          <div className="flex items-center gap-2">
            <Database className="h-4 w-4 text-[#FFB020]" aria-hidden="true" />
            <h2 className="font-display text-sm font-bold text-white">
              ClickHouse · {overview?.tableName ?? 'cohost_events'}
            </h2>
            <span className="font-mono-tabular text-xs text-slate-400">
              {overview?.engine ?? 'MergeTree'} · ORDER BY {overview?.orderBy ?? '(product_id, ts)'}
            </span>
          </div>

          <div className="inline-flex rounded-xl border border-white/10 bg-black/40 p-0.5">
            <button
              type="button"
              data-testid="clickhouse-schema-tab"
              onClick={() => setDbTab('schema')}
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
                dbTab === 'schema'
                  ? 'bg-[#19E3C4] text-[#07090E]'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Table2 className="h-3 w-3" aria-hidden="true" />
              <span>Schema ({overview?.columns.length ?? 9})</span>
            </button>
            <button
              type="button"
              data-testid="clickhouse-rows-tab"
              onClick={() => setDbTab('rows')}
              className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
                dbTab === 'rows'
                  ? 'bg-[#19E3C4] text-[#07090E]'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              Live Rows ({overview?.recentEvents.length ?? 0})
            </button>
          </div>
        </div>

        {dbTab === 'schema' ? (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-white/10 text-slate-400">
                  <th className="py-2 pr-4 font-semibold">Column</th>
                  <th className="py-2 pr-4 font-semibold">ClickHouse Type</th>
                  <th className="py-2 font-semibold">Purpose</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {(overview?.columns ?? []).map((col) => (
                  <tr key={col.name}>
                    <td className="py-2 pr-4 font-mono-tabular font-semibold text-white">
                      {col.name}
                    </td>
                    <td className="py-2 pr-4 font-mono-tabular text-[#19E3C4]">{col.type}</td>
                    <td className="py-2 text-slate-400">{col.comment}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="mt-3 overflow-x-auto">
            {overview && overview.recentEvents.length > 0 ? (
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-white/10 text-slate-400">
                    <th className="py-2 pr-3 font-semibold">Time</th>
                    <th className="py-2 pr-3 font-semibold">Kind</th>
                    <th className="py-2 pr-3 font-semibold">Product</th>
                    <th className="py-2 pr-3 font-semibold">SVG Label</th>
                    <th className="py-2 font-semibold">Lang</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {overview.recentEvents.map((ev, idx) => (
                    <tr key={`${ev.ts}-${idx}`}>
                      <td className="py-2 pr-3 font-mono-tabular text-slate-400">
                        {new Date(ev.ts).toLocaleTimeString([], { hour12: false })}
                      </td>
                      <td className="py-2 pr-3 font-semibold text-white">{ev.kind}</td>
                      <td className="py-2 pr-3 text-slate-300">
                        {productNameById.get(ev.product_id) || ev.product_id}
                      </td>
                      <td className="py-2 pr-3 text-[#19E3C4]">{ev.label || '—'}</td>
                      <td className="py-2 font-mono-tabular uppercase text-slate-400">
                        {ev.language}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className="py-6 text-center text-xs text-slate-400">
                No rows in ClickHouse yet — select an SVG label or answer a question in Live.
              </p>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
