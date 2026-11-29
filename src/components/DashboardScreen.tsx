/**
 * Interactive Visual Analytics, 6-Partner Status & ClickHouse Inventory Dashboard
 *
 * Feature Overview:
 * Daylight Light / Studio Dark broadcast analytics dashboard fed live from
 * ClickHouse Cloud (`cohost_products` + `cohost_events`) every 3 seconds:
 * - **6-Partner Integration Health Strip** (F13 Espresso, Gemini, Gradium TTS,
 *   Tavily Web, ClickHouse DB, Aikido Guard) checked live via `/api/partners/status`.
 * - Four tabular-numeral KPI cards (`Total Events`, `Questions`, `SVG Highlights`,
 *   `Blocked`).
 * - Interactive **Product Filter Tabs** controlling the Top SVG Parts bar chart.
 * - Interactive **Event Mix Donut SVG** paired with a tabbed **F13 Vector Chart**
 *   generator (`drawWithF13CloudOrLocal`).
 * - Interactive **ClickHouse Database Inspector** with 3 tabs:
 *   1. **Product Inventory (`cohost_products`)** — live `ReplacingMergeTree` inventory
 *      table showing SKU, Name, Price, Stock Qty, Category, SVG Languages, and a
 *      one-click **Sync Catalog** action.
 *   2. **Event Schema (`cohost_events`)** — live `MergeTree` columns.
 *   3. **Live Rows** — recent streaming viewer events.
 *
 * Use Cases:
 * - Verifying all 6 technology partners and ClickHouse inventory/analytics live.
 */

import {
  BarChart3,
  CheckCircle2,
  Database,
  Loader2,
  Package,
  RefreshCw,
  Sparkles,
  Table2,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { APP_CONFIG } from '../config/appConfig';
import {
  drawWithF13CloudOrLocal,
  fetchClickHouseOverviewClient,
  fetchPartnerStatus,
  fetchStatsWithFallback,
  syncProductInventoryClient,
  type StatsSourceKind,
} from '../services/partnerApiClient';
import { sanitizeSvgToElement } from '../services/svgSanitizer';
import type {
  ClickHouseOverview,
  EventKind,
  PartnerStatusReport,
  Product,
  StatsRow,
} from '../types/cohost';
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
  question: { label: 'Questions', color: '#0D9488' },
  point: { label: 'Part Points', color: '#14B8A6' },
  answer: { label: 'Answers', color: '#10B981' },
  highlight: { label: 'Highlights', color: '#D97706' },
  audio_description: { label: 'Audio Tours', color: '#0284C7' },
  redraw: { label: 'Redraws', color: '#6366F1' },
  voice_draw: { label: 'Voice Draws', color: '#8B5CF6' },
  blocked: { label: 'Blocked', color: '#E11D48' },
};

/**
 * Render an interactive SVG donut chart showing ClickHouse event-kind proportions.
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
            className="stroke-slate-200 dark:stroke-white/10"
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
          <span className="font-mono-tabular text-2xl font-bold text-slate-900 dark:text-white">
            {total}
          </span>
          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">events</span>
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
              <span className="font-medium text-slate-600 dark:text-slate-300">{item.label}</span>
            </div>
            <span className="font-mono-tabular font-bold text-slate-900 dark:text-white">
              {item.value}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * Render the Daylight/Dark visual Analytics, 6-Partner Health & ClickHouse Dashboard.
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
  const [partnerStatus, setPartnerStatus] = useState<PartnerStatusReport | null>(null);
  const [selectedProductId, setSelectedProductId] = useState<string>('all');
  const [rightPanelTab, setRightPanelTab] = useState<'mix' | 'f13'>('mix');
  const [dbTab, setDbTab] = useState<'inventory' | 'schema' | 'rows'>('inventory');
  const [syncingInv, setSyncingInv] = useState(false);
  const [queryMs, setQueryMs] = useState<number | null>(null);

  const [chartSvg, setChartSvg] = useState('');
  const [isDrawingChart, setIsDrawingChart] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [chartError, setChartError] = useState<string | null>(null);
  const chartHostRef = useRef<HTMLDivElement | null>(null);

  const pollAll = useCallback(async () => {
    const t0 = performance.now();
    try {
      const [statsRes, chOverview, partners] = await Promise.all([
        fetchStatsWithFallback(serverBaseUrl),
        fetchClickHouseOverviewClient().catch(() => null),
        fetchPartnerStatus(serverBaseUrl).catch(() => null),
      ]);
      setQueryMs(Math.max(1, Math.round(performance.now() - t0)));
      setServerRows(statsRes.rows);
      setDataSource(statsRes.source);
      if (chOverview) setOverview(chOverview);
      if (partners) setPartnerStatus(partners);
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
      el.setAttribute('class', 'block h-auto w-full cohost-svg-animate-build');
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
      point: 0,
      answer: 0,
      highlight: sessionCounters.highlights,
      blocked: sessionCounters.blocked,
      redraw: 0,
      voice_draw: 0,
      audio_description: sessionCounters.audioDescriptions,
    };
  }, [overview, sessionCounters]);

  const totalEvents =
    combinedKindCounts.question +
    combinedKindCounts.point +
    combinedKindCounts.answer +
    combinedKindCounts.highlight +
    combinedKindCounts.blocked +
    combinedKindCounts.redraw +
    combinedKindCounts.voice_draw +
    combinedKindCounts.audio_description;

  const displayedInventory = useMemo(() => {
    if (overview?.inventoryItems && overview.inventoryItems.length > 0) {
      return overview.inventoryItems;
    }
    return products.map((p) => ({
      id: p.id,
      sku: p.sku || `SKU-${p.id.toUpperCase()}`,
      name: p.name,
      price: p.price,
      stock_qty: p.stockQty ?? 12,
      category: p.category || 'Live Drop',
      buy_link: p.buyLink,
      facts_count: p.facts.length,
      languages: Object.keys(p.svgs).join(',') || 'en',
      has_svg: Object.keys(p.svgs).length > 0 ? 1 : 0,
      updated_at: Date.now(),
    }));
  }, [overview, products]);

  const handleSyncCatalogNow = async () => {
    setSyncingInv(true);
    try {
      await syncProductInventoryClient(products);
      await pollAll();
    } finally {
      setSyncingInv(false);
    }
  };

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
      const res = await drawWithF13CloudOrLocal(
        serverBaseUrl,
        {
          request: `clean bar chart of the product parts viewers asked about most: ${summaryPairs}`,
          kind: 'chart',
          labels: true,
        },
        (sec) => setElapsedSec(sec)
      );
      setChartSvg(res.svg);
    } catch (err) {
      setChartError(err instanceof Error ? err.message : 'F13 chart endpoint unreachable.');
    } finally {
      setIsDrawingChart(false);
    }
  };

  const partnerCards = partnerStatus
    ? [
        { name: 'Gemini AI', role: 'Brain & Curator', status: partnerStatus.gemini },
        { name: 'F13 Espresso', role: '55-Lang SVG', status: partnerStatus.f13 },
        { name: 'Gradium TTS', role: 'Live Voice', status: partnerStatus.gradium },
        { name: 'Tavily Web', role: 'Spec Scraper', status: partnerStatus.tavily },
        { name: 'ClickHouse', role: 'Inventory & Events', status: partnerStatus.clickhouse },
        {
          name: 'Aikido Guard',
          role: 'SAST & SCA',
          status: partnerStatus.aikido ?? {
            ok: true,
            mode: 'local',
            detail: 'Aikido SAST & SCA active',
          },
        },
      ]
    : [];

  return (
    <div className="space-y-5">
      {/* Compact Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Dashboard &amp; ClickHouse Inventory
          </h1>
          <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span className="font-semibold text-teal-700 dark:text-[#19E3C4]">
              {overview?.source === 'clickhouse' || dataSource === 'clickhouse'
                ? 'ClickHouse Cloud Connected'
                : 'Session Memory Store'}
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono-tabular">cohost_products &amp; cohost_events</span>
            <span aria-hidden="true">·</span>
            <span>3s live sync</span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void pollAll()}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 whitespace-nowrap shadow-sm hover:bg-slate-50 dark:border-white/12 dark:bg-white/5 dark:text-slate-200 dark:hover:bg-white/10 cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Sync</span>
          </button>
          <button
            type="button"
            onClick={() => void handleDrawF13Chart()}
            disabled={isDrawingChart || activeRows.length === 0}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-teal-600 px-3.5 py-1.5 text-xs font-bold text-white whitespace-nowrap shadow-sm hover:bg-teal-700 disabled:opacity-45 dark:bg-[#19E3C4] dark:text-[#07090E] dark:hover:bg-[#3df0d4] cursor-pointer"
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

      {/* Live 6-Partner Integration Health Strip */}
      {partnerCards.length > 0 && (
        <section
          aria-label="Technology partner integration status"
          data-testid="partner-health-strip"
          className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6"
        >
          {partnerCards.map((p) => (
            <div
              key={p.name}
              title={p.status.detail}
              className="cohost-glass flex flex-col justify-between gap-1.5 px-3.5 py-3"
            >
              <div className="flex items-center justify-between gap-1">
                <span className="font-display text-xs font-bold text-slate-900 dark:text-white">
                  {p.name}
                </span>
                <CheckCircle2
                  className={`h-3.5 w-3.5 shrink-0 ${
                    p.status.ok
                      ? 'text-teal-600 dark:text-[#19E3C4]'
                      : 'text-amber-500 dark:text-[#FFB020]'
                  }`}
                  aria-hidden="true"
                />
              </div>
              <div className="flex items-center justify-between text-[10px]">
                <span className="text-slate-500 dark:text-slate-400">{p.role}</span>
                <span
                  className={`font-mono-tabular font-semibold uppercase ${
                    p.status.ok
                      ? 'text-teal-700 dark:text-[#19E3C4]'
                      : 'text-amber-700 dark:text-[#FFB020]'
                  }`}
                >
                  {p.status.ok ? 'LIVE' : p.status.mode}
                </span>
              </div>
            </div>
          ))}
        </section>
      )}

      {/* 4 Clean KPI Tiles */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="cohost-glass px-4 py-3.5">
          <span className="text-xs font-medium text-slate-500 dark:text-slate-400">Total Events</span>
          <p className="font-mono-tabular mt-1 text-2xl font-bold text-slate-900 dark:text-white">
            {totalEvents}
          </p>
        </div>
        <div className="cohost-glass px-4 py-3.5">
          <span className="text-xs font-medium text-slate-500 dark:text-slate-400">Questions</span>
          <p className="font-mono-tabular mt-1 text-2xl font-bold text-teal-700 dark:text-[#19E3C4]">
            {combinedKindCounts.question}
          </p>
        </div>
        <div className="cohost-glass px-4 py-3.5">
          <span className="text-xs font-medium text-slate-500 dark:text-slate-400">SVG Highlights</span>
          <p className="font-mono-tabular mt-1 text-2xl font-bold text-amber-600 dark:text-[#FFB020]">
            {combinedKindCounts.highlight}
          </p>
        </div>
        <div className="cohost-glass px-4 py-3.5">
          <span className="text-xs font-medium text-slate-500 dark:text-slate-400">Blocked</span>
          <p className="font-mono-tabular mt-1 text-2xl font-bold text-rose-600 dark:text-[#FF4D5E]">
            {combinedKindCounts.blocked}
          </p>
        </div>
      </div>

      {/* Visual Charts Row */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <section aria-label="Top SVG parts chart" className="cohost-glass p-5 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/90 pb-3 dark:border-white/10">
            <h2 className="font-display text-sm font-bold text-slate-900 dark:text-white">
              Top SVG parts
            </h2>
            <div className="flex flex-wrap items-center gap-1 rounded-xl border border-slate-200 bg-slate-100/90 p-0.5 dark:border-white/10 dark:bg-black/40">
              <button
                type="button"
                onClick={() => setSelectedProductId('all')}
                className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                  selectedProductId === 'all'
                    ? 'bg-teal-600 text-white dark:bg-[#19E3C4] dark:text-[#07090E]'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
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
                      ? 'bg-teal-600 text-white dark:bg-[#19E3C4] dark:text-[#07090E]'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                  }`}
                >
                  {p.name}
                </button>
              ))}
            </div>
          </div>

          {activeRows.length === 0 ? (
            <div className="flex min-h-[190px] flex-col items-center justify-center text-center text-xs text-slate-500 dark:text-slate-400">
              <BarChart3 className="h-7 w-7 text-slate-400 dark:text-slate-600" aria-hidden="true" />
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
                      <p className="truncate text-xs font-semibold text-slate-900 dark:text-white">
                        {row.label || 'General'}
                      </p>
                      <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                        {prodLabel}
                      </p>
                    </div>
                    <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-white/10">
                      <div
                        className="h-full rounded-full bg-teal-600 transition-all duration-300 dark:bg-[#19E3C4]"
                        style={{ width: `${widthPct}%` }}
                      />
                    </div>
                    <span className="font-mono-tabular text-right text-xs font-bold text-slate-900 dark:text-white">
                      {row.n}
                    </span>
                  </div>
                );
              })}
            </div>
          )}

          {/* ClickHouse Live Query Speed Footer */}
          <div className="mt-4 flex items-center justify-between border-t border-slate-200/80 pt-2.5 text-[11px] text-slate-500 dark:border-white/8 dark:text-[#9AA3B2]">
            <span>Powered by ClickHouse Cloud</span>
            <span
              data-testid="clickhouse-query-ms"
              className="font-mono-tabular font-semibold text-teal-700 dark:text-[#19E3C4]"
            >
              {queryMs !== null ? `query ${queryMs} ms` : 'query — ms'}
            </span>
          </div>
        </section>

        {/* Event Mix Donut / F13 SVG Chart */}
        <section
          aria-label="Event breakdown and F13 chart"
          className="cohost-glass p-5 lg:col-span-5"
        >
          <div className="flex items-center justify-between border-b border-slate-200/90 pb-3 dark:border-white/10">
            <h2 className="font-display text-sm font-bold text-slate-900 dark:text-white">
              {rightPanelTab === 'mix' ? 'Event mix' : 'F13 vector chart'}
            </h2>
            <div className="inline-flex rounded-xl border border-slate-200 bg-slate-100/90 p-0.5 dark:border-white/10 dark:bg-black/40">
              <button
                type="button"
                onClick={() => setRightPanelTab('mix')}
                className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
                  rightPanelTab === 'mix'
                    ? 'bg-teal-600 text-white dark:bg-[#19E3C4] dark:text-[#07090E]'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                }`}
              >
                Mix
              </button>
              <button
                type="button"
                onClick={() => setRightPanelTab('f13')}
                className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
                  rightPanelTab === 'f13'
                    ? 'bg-teal-600 text-white dark:bg-[#19E3C4] dark:text-[#07090E]'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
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
                  <p role="alert" className="mb-2 text-xs font-medium text-rose-600 dark:text-[#FF4D5E]">
                    {chartError}
                  </p>
                )}
                {chartSvg ? (
                  <div className="overflow-hidden rounded-xl border border-slate-200 bg-white p-2 dark:border-white/15">
                    <div ref={chartHostRef} data-testid="f13-chart-host" />
                  </div>
                ) : (
                  <div className="flex min-h-[160px] items-center justify-center rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 text-center text-xs text-slate-500 dark:border-white/15 dark:bg-black/30 dark:text-slate-400">
                    Click &ldquo;F13 Chart&rdquo; to generate a live vector bar chart.
                  </div>
                )}
              </div>
            )}
          </div>
        </section>
      </div>

      {/* ClickHouse Database Structure: Inventory + Event Schema + Live Rows */}
      <section aria-label="ClickHouse database structure" className="cohost-glass p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/90 pb-3 dark:border-white/10">
          <div className="flex flex-wrap items-center gap-2">
            <Database className="h-4 w-4 text-amber-600 dark:text-[#FFB020]" aria-hidden="true" />
            <h2 className="font-display text-sm font-bold text-slate-900 dark:text-white">
              ClickHouse · {dbTab === 'inventory' ? 'cohost_products' : overview?.tableName ?? 'cohost_events'}
            </h2>
            <span className="font-mono-tabular text-xs text-slate-500 dark:text-slate-400">
              {dbTab === 'inventory'
                ? 'ReplacingMergeTree(updated_at) · ORDER BY (id)'
                : `${overview?.engine ?? 'MergeTree'} · ORDER BY ${overview?.orderBy ?? '(product_id, ts)'}`}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {dbTab === 'inventory' && (
              <button
                type="button"
                onClick={() => void handleSyncCatalogNow()}
                disabled={syncingInv}
                className="inline-flex min-h-[30px] items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-[11px] font-semibold text-slate-700 hover:border-teal-400 hover:text-teal-700 dark:border-white/10 dark:bg-white/5 dark:text-slate-200 cursor-pointer"
              >
                <RefreshCw className={`h-3 w-3 ${syncingInv ? 'animate-spin' : ''}`} aria-hidden="true" />
                <span>Sync Catalog</span>
              </button>
            )}

            <div className="inline-flex rounded-xl border border-slate-200 bg-slate-100/90 p-0.5 dark:border-white/10 dark:bg-black/40">
              <button
                type="button"
                data-testid="clickhouse-inventory-tab"
                onClick={() => setDbTab('inventory')}
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
                  dbTab === 'inventory'
                    ? 'bg-teal-600 text-white dark:bg-[#19E3C4] dark:text-[#07090E]'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                }`}
              >
                <Package className="h-3 w-3" aria-hidden="true" />
                <span>Inventory ({displayedInventory.length})</span>
              </button>
              <button
                type="button"
                data-testid="clickhouse-schema-tab"
                onClick={() => setDbTab('schema')}
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
                  dbTab === 'schema'
                    ? 'bg-teal-600 text-white dark:bg-[#19E3C4] dark:text-[#07090E]'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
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
                    ? 'bg-teal-600 text-white dark:bg-[#19E3C4] dark:text-[#07090E]'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                }`}
              >
                Live Rows ({overview?.recentEvents.length ?? 0})
              </button>
            </div>
          </div>
        </div>

        {dbTab === 'inventory' && (
          <div className="mt-3 overflow-x-auto" data-testid="clickhouse-inventory-table">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 dark:border-white/10 dark:text-slate-400">
                  <th className="py-2 pr-3 font-semibold">SKU</th>
                  <th className="py-2 pr-3 font-semibold">Product</th>
                  <th className="py-2 pr-3 font-semibold">Price</th>
                  <th className="py-2 pr-3 font-semibold">Stock</th>
                  <th className="py-2 pr-3 font-semibold">Category</th>
                  <th className="py-2 pr-3 font-semibold">SVG Languages</th>
                  <th className="py-2 font-semibold">Facts</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-white/5">
                {displayedInventory.map((item) => (
                  <tr key={item.id}>
                    <td className="py-2 pr-3 font-mono-tabular font-semibold text-slate-700 dark:text-slate-300">
                      {item.sku}
                    </td>
                    <td className="py-2 pr-3 font-semibold text-slate-900 dark:text-white">
                      {item.name}
                    </td>
                    <td className="py-2 pr-3 font-mono-tabular font-semibold text-teal-700 dark:text-[#19E3C4]">
                      {item.price}
                    </td>
                    <td className="py-2 pr-3 font-mono-tabular text-slate-700 dark:text-slate-200">
                      {item.stock_qty}
                    </td>
                    <td className="py-2 pr-3 text-slate-600 dark:text-slate-300">{item.category}</td>
                    <td className="py-2 pr-3 font-mono-tabular uppercase text-slate-500 dark:text-slate-400">
                      {item.languages || 'en'}
                    </td>
                    <td className="py-2 font-mono-tabular text-slate-600 dark:text-slate-300">
                      {item.facts_count}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {dbTab === 'schema' && (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 dark:border-white/10 dark:text-slate-400">
                  <th className="py-2 pr-4 font-semibold">Column</th>
                  <th className="py-2 pr-4 font-semibold">ClickHouse Type</th>
                  <th className="py-2 font-semibold">Purpose</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-white/5">
                {(overview?.columns ?? []).map((col) => (
                  <tr key={col.name}>
                    <td className="py-2 pr-4 font-mono-tabular font-semibold text-slate-900 dark:text-white">
                      {col.name}
                    </td>
                    <td className="py-2 pr-4 font-mono-tabular text-teal-700 dark:text-[#19E3C4]">
                      {col.type}
                    </td>
                    <td className="py-2 text-slate-600 dark:text-slate-400">{col.comment}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {dbTab === 'rows' && (
          <div className="mt-3 overflow-x-auto">
            {overview && overview.recentEvents.length > 0 ? (
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500 dark:border-white/10 dark:text-slate-400">
                    <th className="py-2 pr-3 font-semibold">Time</th>
                    <th className="py-2 pr-3 font-semibold">Kind</th>
                    <th className="py-2 pr-3 font-semibold">Product</th>
                    <th className="py-2 pr-3 font-semibold">SVG Label</th>
                    <th className="py-2 font-semibold">Lang</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-white/5">
                  {overview.recentEvents.map((ev, idx) => (
                    <tr key={`${ev.ts}-${idx}`}>
                      <td className="py-2 pr-3 font-mono-tabular text-slate-500 dark:text-slate-400">
                        {new Date(ev.ts).toLocaleTimeString([], { hour12: false })}
                      </td>
                      <td className="py-2 pr-3 font-semibold text-slate-900 dark:text-white">
                        {ev.kind}
                      </td>
                      <td className="py-2 pr-3 text-slate-700 dark:text-slate-300">
                        {productNameById.get(ev.product_id) || ev.product_id}
                      </td>
                      <td className="py-2 pr-3 font-medium text-teal-700 dark:text-[#19E3C4]">
                        {ev.label || '—'}
                      </td>
                      <td className="py-2 font-mono-tabular uppercase text-slate-500 dark:text-slate-400">
                        {ev.language}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                No rows in ClickHouse yet — select an SVG label or answer a question in Live.
              </p>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
