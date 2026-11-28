/**
 * Server-Side ClickHouse Cloud Analytics Service for Co-Host
 *
 * Feature Overview:
 * Handles all ClickHouse Cloud HTTPS reads and writes strictly on the Express
 * server using `CLICKHOUSE_URL`, `CLICKHOUSE_USER`, and `CLICKHOUSE_PASSWORD`
 * from `process.env` so credentials never reach the browser.
 * - `cleanAnalyticsEvent`: whitelists the 9 schema fields from `docs/CLICKHOUSE.md`
 *   (`ts`, `session`, `product_id`, `label_id`, `label`, `kind`, `viewer`,
 *   `language`, `blocked`), enforces valid `kind` values and string length caps.
 * - `insertClickHouseEvent`: sends `INSERT INTO cohost_events FORMAT JSONEachRow`
 *   with Basic auth over HTTPS (and falls back to an in-memory server buffer
 *   when ClickHouse secrets are not yet configured).
 * - `fetchClickHouseStats`: executes the `docs/CLICKHOUSE.md` top-10 asked-parts
 *   `SELECT ... FORMAT JSON` query and returns structured `StatsRow[]`.
 * - `checkClickHouseHealth`: runs a harmless `SELECT 1 FORMAT JSON` probe.
 *
 * Use Cases:
 * - Recording every viewer question, part highlight, blocked attack, and audio
 *   description event in ClickHouse Cloud.
 * - Powering the 3-second polling seller Dashboard with zero browser secrets.
 */

import type {
  AnalyticsEventPayload,
  ClickHouseColumn,
  ClickHouseOverview,
  ClickHouseRecentEvent,
  EventKind,
  PartnerHealthItem,
  StatsRow,
} from '../types/cohost';
import { logFunctionCall } from '../utils/logger';

export interface CleanClickHouseEvent {
  ts: number;
  session: string;
  product_id: string;
  label_id: string;
  label: string;
  kind: EventKind;
  viewer: string;
  language: string;
  blocked: 0 | 1;
}

const VALID_KINDS: readonly EventKind[] = [
  'question',
  'highlight',
  'blocked',
  'audio_description',
];

const CREATE_TABLE_QUERY =
  'CREATE TABLE IF NOT EXISTS cohost_events (' +
  'ts UInt64, session String, product_id String, label_id String, label String, ' +
  'kind LowCardinality(String), viewer String, language LowCardinality(String), blocked UInt8' +
  ') ENGINE = MergeTree ORDER BY (product_id, ts)';

const STATS_QUERY =
  "SELECT product_id, label, count() AS n FROM cohost_events WHERE kind = 'question' " +
  'GROUP BY product_id, label ORDER BY n DESC LIMIT 10 FORMAT JSON';

const INSERT_QUERY = 'INSERT INTO cohost_events FORMAT JSONEachRow';

const MAX_MEMORY_EVENTS = 5000;
const memoryEvents: CleanClickHouseEvent[] = [];
let tableEnsured = false;

/**
 * Validate and normalize `process.env.CLICKHOUSE_URL` (or `CLICKHOUSE_HOST`),
 * allowing only HTTP/HTTPS protocols.
 *
 * @returns Normalized ClickHouse base URL or null if unconfigured/invalid.
 */
function getValidatedClickHouseUrl(): string | null {
  let raw = (process.env.CLICKHOUSE_URL || process.env.CLICKHOUSE_HOST || '').trim();
  if (!raw) {
    return null;
  }
  if (!raw.startsWith('http://') && !raw.startsWith('https://')) {
    raw = `https://${raw}${raw.includes(':') ? '' : ':8443'}`;
  }
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
    return parsed.toString().replace(/\/+$/, '');
  } catch {
    return null;
  }
}

/**
 * Determine whether ClickHouse Cloud URL is configured in server secrets.
 *
 * @returns True if `CLICKHOUSE_URL` (or `CLICKHOUSE_HOST`) is a valid HTTP/HTTPS endpoint.
 */
export function isClickHouseConfigured(): boolean {
  const url = getValidatedClickHouseUrl();
  return url !== null && !url.includes('console.clickhouse.cloud');
}

/**
 * Check whether any ClickHouse credential secret (`CLICKHOUSE_PASSWORD` or
 * `CLICKHOUSE_API_KEY`) is present in `process.env`, without exposing its value.
 *
 * @returns True if a ClickHouse password or API key is set.
 */
function hasClickHouseCredential(): boolean {
  return Boolean(
    process.env.CLICKHOUSE_PASSWORD?.trim() ||
      process.env.CLICKHOUSE_API_KEY?.trim() ||
      process.env.CLICKHOUSE_KEY?.trim()
  );
}

/**
 * Whitelist, type-coerce, and length-cap an analytics event prior to insertion
 * into ClickHouse (`cohost_events`) or the in-memory fallback store.
 *
 * @param raw - Untrusted incoming analytics payload.
 * @returns Strict `CleanClickHouseEvent` matching the `cohost_events` schema.
 */
export function cleanAnalyticsEvent(raw: Partial<AnalyticsEventPayload>): CleanClickHouseEvent {
  logFunctionCall('cleanAnalyticsEvent', {
    kind: raw.kind ?? 'question',
    product_id: raw.product_id ?? '',
  });

  const cleanStr = (val: unknown, max = 200): string =>
    String(val ?? '')
      .replace(/[\u0000-\u001f\u007f]/g, ' ')
      .trim()
      .slice(0, max);

  const rawTs = Number(raw.ts);
  const ts = Number.isFinite(rawTs) && rawTs > 0 ? Math.floor(rawTs) : Date.now();
  const kind: EventKind = VALID_KINDS.includes(raw.kind as EventKind)
    ? (raw.kind as EventKind)
    : 'question';

  return {
    ts,
    session: cleanStr(raw.session || 'live-stream', 100),
    product_id: cleanStr(raw.product_id, 100),
    label_id: cleanStr(raw.label_id, 100),
    label: cleanStr(raw.label, 200),
    kind,
    viewer: cleanStr(raw.viewer, 60),
    language: cleanStr(raw.language || 'en', 16),
    blocked: raw.blocked || kind === 'blocked' ? 1 : 0,
  };
}

/**
 * Execute an authenticated HTTPS POST against ClickHouse Cloud using Basic auth
 * (`CLICKHOUSE_USER` + `CLICKHOUSE_PASSWORD` or `CLICKHOUSE_API_KEY`).
 *
 * @param sql - Static parameterized/whitelisted SQL statement.
 * @param body - Optional JSONEachRow payload body.
 * @returns Raw response text from ClickHouse.
 */
async function queryClickHouse(sql: string, body?: string): Promise<string> {
  const baseUrl = getValidatedClickHouseUrl();
  if (!baseUrl) {
    throw new Error('ClickHouse URL is not configured.');
  }
  const user = process.env.CLICKHOUSE_USER?.trim() || 'default';
  const password = (
    process.env.CLICKHOUSE_PASSWORD ??
    process.env.CLICKHOUSE_API_KEY ??
    process.env.CLICKHOUSE_KEY ??
    ''
  ).trim();
  const basicAuth = Buffer.from(`${user}:${password}`, 'utf8').toString('base64');

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12_000);
  try {
    const response = await fetch(`${baseUrl}/?query=${encodeURIComponent(sql)}`, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${basicAuth}`,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body,
      signal: controller.signal,
    });

    const text = await response.text();
    if (!response.ok) {
      throw new Error(`ClickHouse HTTP ${response.status}: ${text.slice(0, 180)}`);
    }
    return text;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Idempotently ensure the `cohost_events` table exists in ClickHouse Cloud
 * before executing inserts or stats queries.
 */
async function ensureClickHouseTable(): Promise<void> {
  if (tableEnsured) {
    return;
  }
  logFunctionCall('ensureClickHouseTable');
  await queryClickHouse(CREATE_TABLE_QUERY);
  tableEnsured = true;
}

/**
 * Insert a cleaned analytics event into ClickHouse Cloud (or the server's
 * in-memory fallback when ClickHouse secrets are not configured).
 *
 * @param payload - Raw event payload.
 * @returns Storage destination (`'clickhouse'` or `'memory'`) and status.
 */
export async function insertClickHouseEvent(
  payload: Partial<AnalyticsEventPayload>
): Promise<{ ok: boolean; source: 'clickhouse' | 'memory'; error?: string }> {
  const cleaned = cleanAnalyticsEvent(payload);
  logFunctionCall('insertClickHouseEvent', {
    kind: cleaned.kind,
    product_id: cleaned.product_id,
    label: cleaned.label,
    blocked: cleaned.blocked,
  });

  if (!isClickHouseConfigured()) {
    memoryEvents.push(cleaned);
    if (memoryEvents.length > MAX_MEMORY_EVENTS) {
      memoryEvents.splice(0, memoryEvents.length - MAX_MEMORY_EVENTS);
    }
    return { ok: true, source: 'memory' };
  }

  try {
    await ensureClickHouseTable();
    await queryClickHouse(INSERT_QUERY, JSON.stringify(cleaned));
    return { ok: true, source: 'clickhouse' };
  } catch (err) {
    memoryEvents.push(cleaned);
    return {
      ok: false,
      source: 'memory',
      error: err instanceof Error ? err.message : 'ClickHouse insert failed',
    };
  }
}

/**
 * Retrieve the top-10 most-asked parts from ClickHouse Cloud using the exact
 * `docs/CLICKHOUSE.md` query, or aggregate from the in-memory store if unset.
 *
 * @returns Configured flag, source (`'clickhouse'` or `'memory'`), and rows.
 */
export async function fetchClickHouseStats(): Promise<{
  configured: boolean;
  source: 'clickhouse' | 'memory';
  rows: StatsRow[];
  error?: string;
}> {
  logFunctionCall('fetchClickHouseStats');

  if (isClickHouseConfigured()) {
    try {
      await ensureClickHouseTable();
      const rawText = await queryClickHouse(STATS_QUERY);
      const parsed = JSON.parse(rawText) as {
        data?: Array<{ product_id?: string; label?: string; n?: number | string }>;
      };
      const rows: StatsRow[] = Array.isArray(parsed.data)
        ? parsed.data.map((r) => ({
            product_id: String(r.product_id ?? ''),
            label: String(r.label ?? ''),
            n: Number(r.n ?? 0),
          }))
        : [];
      return { configured: true, source: 'clickhouse', rows };
    } catch (err) {
      return {
        configured: true,
        source: 'memory',
        rows: aggregateMemoryStats(),
        error: err instanceof Error ? err.message : 'ClickHouse query failed',
      };
    }
  }

  return {
    configured: false,
    source: 'memory',
    rows: aggregateMemoryStats(),
  };
}

/**
 * Aggregate question counts from the server's in-memory fallback event store.
 *
 * @returns Sorted top-10 `StatsRow[]`.
 */
function aggregateMemoryStats(): StatsRow[] {
  const counts = new Map<string, StatsRow>();
  for (const ev of memoryEvents) {
    if (ev.kind !== 'question') {
      continue;
    }
    const key = `${ev.product_id}::${ev.label}`;
    const existing = counts.get(key);
    if (existing) {
      existing.n += 1;
    } else {
      counts.set(key, {
        product_id: ev.product_id,
        label: ev.label,
        n: 1,
      });
    }
  }
  return Array.from(counts.values())
    .sort((a, b) => b.n - a.n)
    .slice(0, 10);
}

/**
 * Run a harmless `SELECT 1 FORMAT JSON` ClickHouse probe for Settings status.
 * Never returns or logs credentials.
 *
 * @returns `PartnerHealthItem` summarizing ClickHouse Cloud availability.
 */
export async function checkClickHouseHealth(): Promise<PartnerHealthItem> {
  logFunctionCall('checkClickHouseHealth');
  const validatedUrl = getValidatedClickHouseUrl();
  if (!validatedUrl) {
    const hasCred = hasClickHouseCredential();
    return {
      ok: false,
      mode: 'memory',
      detail: hasCred
        ? 'ClickHouse key/password detected — also add CLICKHOUSE_URL (https://<id>.clickhouse.cloud:8443) in AI Studio secrets.'
        : 'CLICKHOUSE_URL not set in AI Studio secrets (using in-memory / local fallback).',
    };
  }
  if (validatedUrl.includes('console.clickhouse.cloud')) {
    return {
      ok: false,
      mode: 'memory',
      detail:
        'CLICKHOUSE_URL is the console UI link — copy the Connect → HTTPS endpoint (https://<host>.clickhouse.cloud:8443) instead.',
    };
  }
  try {
    await queryClickHouse('SELECT 1 FORMAT JSON');
    return {
      ok: true,
      mode: 'ClickHouse Cloud',
      detail: 'Connected via HTTPS (SELECT 1 succeeded).',
    };
  } catch (err) {
    return {
      ok: false,
      mode: 'memory',
      detail: err instanceof Error ? err.message : 'ClickHouse connection failed',
    };
  }
}

const DEFAULT_SCHEMA_COLUMNS: readonly ClickHouseColumn[] = [
  { name: 'ts', type: 'UInt64', comment: 'Epoch milliseconds' },
  { name: 'session', type: 'String', comment: 'Stream session ID' },
  { name: 'product_id', type: 'String', comment: 'Catalog product ID' },
  { name: 'label_id', type: 'String', comment: 'SVG scene label ID' },
  { name: 'label', type: 'String', comment: 'Exact F13 SVG label' },
  { name: 'kind', type: 'LowCardinality(String)', comment: 'question | highlight | blocked | audio_description' },
  { name: 'viewer', type: 'String', comment: 'Viewer handle or host' },
  { name: 'language', type: 'LowCardinality(String)', comment: 'ISO-639-1 code' },
  { name: 'blocked', type: 'UInt8', comment: '1 if blocked by Aikido guard' },
];

/**
 * Retrieve the live ClickHouse database structure (`DESCRIBE TABLE cohost_events`),
 * event-kind totals, and the latest 12 streaming rows for the redesigned visual
 * Analytics dashboard. Falls back seamlessly to schema metadata + memory buffer.
 *
 * @returns `ClickHouseOverview` snapshot.
 */
export async function fetchClickHouseOverview(): Promise<ClickHouseOverview> {
  logFunctionCall('fetchClickHouseOverview');

  const emptyCounts: Record<EventKind, number> = {
    question: 0,
    highlight: 0,
    blocked: 0,
    audio_description: 0,
  };

  if (isClickHouseConfigured()) {
    try {
      await ensureClickHouseTable();
      const [descRaw, countsRaw, recentRaw] = await Promise.all([
        queryClickHouse('DESCRIBE TABLE cohost_events FORMAT JSON'),
        queryClickHouse('SELECT kind, count() AS n FROM cohost_events GROUP BY kind FORMAT JSON'),
        queryClickHouse(
          'SELECT ts, product_id, label, kind, viewer, language, blocked FROM cohost_events ORDER BY ts DESC LIMIT 12 FORMAT JSON'
        ),
      ]);

      const descParsed = JSON.parse(descRaw) as {
        data?: Array<{ name?: string; type?: string; comment?: string }>;
      };
      const countsParsed = JSON.parse(countsRaw) as {
        data?: Array<{ kind?: string; n?: number | string }>;
      };
      const recentParsed = JSON.parse(recentRaw) as {
        data?: Array<Partial<ClickHouseRecentEvent>>;
      };

      const kindCounts: Record<EventKind, number> = { ...emptyCounts };
      let totalRows = 0;
      for (const row of countsParsed.data ?? []) {
        const k = row.kind as EventKind;
        const n = Number(row.n ?? 0);
        totalRows += n;
        if (k in kindCounts) {
          kindCounts[k] = n;
        }
      }

      const columns: ClickHouseColumn[] =
        Array.isArray(descParsed.data) && descParsed.data.length > 0
          ? descParsed.data.map((col) => ({
              name: String(col.name ?? ''),
              type: String(col.type ?? ''),
              comment:
                col.comment ||
                DEFAULT_SCHEMA_COLUMNS.find((d) => d.name === col.name)?.comment ||
                '',
            }))
          : [...DEFAULT_SCHEMA_COLUMNS];

      const recentEvents: ClickHouseRecentEvent[] = (recentParsed.data ?? []).map((ev) => ({
        ts: Number(ev.ts ?? Date.now()),
        product_id: String(ev.product_id ?? ''),
        label: String(ev.label ?? ''),
        kind: (VALID_KINDS.includes(ev.kind as EventKind) ? ev.kind : 'question') as EventKind,
        viewer: String(ev.viewer ?? ''),
        language: String(ev.language ?? 'en'),
        blocked: Number(ev.blocked ?? 0),
      }));

      return {
        source: 'clickhouse',
        tableName: 'cohost_events',
        engine: 'MergeTree',
        orderBy: '(product_id, ts)',
        totalRows,
        columns,
        kindCounts,
        recentEvents,
      };
    } catch {
      // Fall through cleanly to memory overview.
    }
  }

  const kindCounts: Record<EventKind, number> = { ...emptyCounts };
  for (const ev of memoryEvents) {
    kindCounts[ev.kind] = (kindCounts[ev.kind] ?? 0) + 1;
  }

  return {
    source: 'memory',
    tableName: 'cohost_events',
    engine: 'MergeTree',
    orderBy: '(product_id, ts)',
    totalRows: memoryEvents.length,
    columns: [...DEFAULT_SCHEMA_COLUMNS],
    kindCounts,
    recentEvents: [...memoryEvents]
      .reverse()
      .slice(0, 12)
      .map((ev) => ({
        ts: ev.ts,
        product_id: ev.product_id,
        label: ev.label,
        kind: ev.kind,
        viewer: ev.viewer,
        language: ev.language,
        blocked: ev.blocked,
      })),
  };
}

