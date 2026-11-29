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

import crypto from 'node:crypto';
import type {
  AnalyticsEventPayload,
  ClickHouseColumn,
  ClickHouseInventoryItem,
  ClickHouseOverview,
  ClickHouseRecentEvent,
  EventKind,
  PartnerHealthItem,
  Product,
  StatsRow,
} from '../types/cohost';
import { logFunctionCall } from '../utils/logger.ts';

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
  'point',
  'answer',
  'blocked',
  'redraw',
  'voice_draw',
  'highlight',
  'audio_description',
];

/**
 * Deterministically SHA-256 hash a viewer handle on the server before storing
 * in ClickHouse so raw viewer PII never lands in analytics tables.
 * Preserves internal host/system tags (`host`, `system`, empty string) cleanly.
 *
 * @param rawViewer - Raw viewer handle or empty string.
 * @returns Hashed handle (`v_<12hex>`) or system token.
 */
export function hashViewerName(rawViewer: string): string {
  const cleaned = String(rawViewer ?? '').trim();
  if (!cleaned) return '';
  if (cleaned === 'host' || cleaned === 'system' || /^v_[0-9a-f]{12}$/.test(cleaned)) {
    return cleaned;
  }
  const digest = crypto.createHash('sha256').update(cleaned.toLowerCase()).digest('hex');
  return `v_${digest.slice(0, 12)}`;
}

const CREATE_TABLE_QUERY =
  'CREATE TABLE IF NOT EXISTS cohost_events (' +
  'ts UInt64, session String, product_id String, label_id String, label String, ' +
  'kind LowCardinality(String), viewer String, language LowCardinality(String), blocked UInt8' +
  ') ENGINE = MergeTree ORDER BY (product_id, ts)';

const STATS_QUERY =
  "SELECT product_id, label, count() AS n FROM cohost_events WHERE kind = 'question' " +
  'GROUP BY product_id, label ORDER BY n DESC LIMIT 10 FORMAT JSON';

const INSERT_QUERY = 'INSERT INTO cohost_events FORMAT JSONEachRow';

const CREATE_INVENTORY_TABLE_QUERY =
  'CREATE TABLE IF NOT EXISTS cohost_products (' +
  'id String, sku String, name String, price String, stock_qty Int32, ' +
  'category LowCardinality(String), buy_link String, facts_count UInt16, ' +
  'languages String, has_svg UInt8, updated_at UInt64' +
  ') ENGINE = ReplacingMergeTree(updated_at) ORDER BY (id)';

const INSERT_INVENTORY_QUERY = 'INSERT INTO cohost_products FORMAT JSONEachRow';

const INVENTORY_SCHEMA_COLUMNS: readonly ClickHouseColumn[] = [
  { name: 'id', type: 'String', comment: 'Primary product identifier' },
  { name: 'sku', type: 'String', comment: 'Seller inventory SKU' },
  { name: 'name', type: 'String', comment: 'Product display title' },
  { name: 'price', type: 'String', comment: 'Formatted live price' },
  { name: 'stock_qty', type: 'Int32', comment: 'Units available in stock' },
  { name: 'category', type: 'LowCardinality(String)', comment: 'Merchandising category' },
  { name: 'buy_link', type: 'String', comment: 'Verified checkout URL' },
  { name: 'facts_count', type: 'UInt16', comment: 'Seller-verified spec bullets' },
  { name: 'languages', type: 'String', comment: 'F13 SVG language codes ready' },
  { name: 'has_svg', type: 'UInt8', comment: '1 if F13 vector overlay ready' },
  { name: 'updated_at', type: 'UInt64', comment: 'ReplacingMergeTree version ms' },
];

const MAX_MEMORY_EVENTS = 5000;
const memoryEvents: CleanClickHouseEvent[] = [];
const memoryInventory = new Map<string, ClickHouseInventoryItem>();
let tableEnsured = false;
let inventoryTableEnsured = false;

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
    viewer: hashViewerName(cleanStr(raw.viewer, 60)),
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
 * Idempotently ensure the `cohost_products` inventory table exists in ClickHouse Cloud.
 */
async function ensureInventoryTable(): Promise<void> {
  if (inventoryTableEnsured) {
    return;
  }
  logFunctionCall('ensureInventoryTable');
  await queryClickHouse(CREATE_INVENTORY_TABLE_QUERY);
  inventoryTableEnsured = true;
}

/**
 * Run on Express startup to create `cohost_events` and `cohost_products` in
 * ClickHouse Cloud whenever credentials are configured. Safe no-op if unset.
 */
export async function initClickHouseOnStartup(): Promise<void> {
  if (!isClickHouseConfigured()) {
    return;
  }
  logFunctionCall('initClickHouseOnStartup');
  try {
    await Promise.all([ensureClickHouseTable(), ensureInventoryTable()]);
  } catch (err) {
    console.warn(
      '[CoHost] ClickHouse startup table init deferred:',
      err instanceof Error ? err.message : 'unknown error'
    );
  }
}

/**
 * Normalize an incoming Product object into a strict `cohost_products` row.
 * Exported as a pure function for deterministic unit testing.
 *
 * @param product - Partial product object from the seller catalog.
 * @returns Sanitized `ClickHouseInventoryItem` row.
 */
export function cleanInventoryProduct(product: Partial<Product>): ClickHouseInventoryItem {
  const cleanStr = (val: unknown, max = 200): string =>
    String(val ?? '')
      .replace(/[\u0000-\u001f\u007f]/g, ' ')
      .trim()
      .slice(0, max);

  const id = cleanStr(product.id || product.name || 'item', 80).toLowerCase().replace(/\s+/g, '-');
  const sku = cleanStr(product.sku || `SKU-${id.slice(0, 8).toUpperCase()}`, 40);
  const svgLangs = product.svgs
    ? Object.entries(product.svgs)
        .filter(([, markup]) => typeof markup === 'string' && markup.includes('<svg'))
        .map(([code]) => code)
    : [];
  const rawStock = Number(product.stockQty);
  const stock_qty = Number.isFinite(rawStock) && rawStock >= 0 ? Math.floor(rawStock) : 12;

  return {
    id,
    sku,
    name: cleanStr(product.name || 'Untitled Product', 120),
    price: cleanStr(product.price || '$0', 32),
    stock_qty,
    category: cleanStr(product.category || 'Live Catalog', 60),
    buy_link: cleanStr(product.buyLink || '', 260),
    facts_count: Array.isArray(product.facts) ? product.facts.filter(Boolean).length : 0,
    languages: svgLangs.join(', '),
    has_svg: svgLangs.length > 0 ? 1 : 0,
    updated_at: Date.now(),
  };
}

/**
 * Upsert one or more seller catalog products into ClickHouse `cohost_products`
 * (or the server's in-memory inventory map when ClickHouse is unconfigured).
 *
 * @param products - Array of catalog products to persist.
 * @returns Destination (`'clickhouse'` or `'memory'`) and row count.
 */
export async function upsertClickHouseProducts(
  products: Array<Partial<Product>>
): Promise<{ ok: boolean; source: 'clickhouse' | 'memory'; count: number; error?: string }> {
  const cleaned = products.slice(0, 100).map((p) => cleanInventoryProduct(p));
  logFunctionCall('upsertClickHouseProducts', { count: cleaned.length });

  for (const row of cleaned) {
    memoryInventory.set(row.id, row);
  }

  if (!isClickHouseConfigured() || cleaned.length === 0) {
    return { ok: true, source: 'memory', count: cleaned.length };
  }

  try {
    await ensureInventoryTable();
    const jsonEachRow = cleaned.map((r) => JSON.stringify(r)).join('\n');
    await queryClickHouse(INSERT_INVENTORY_QUERY, jsonEachRow);
    return { ok: true, source: 'clickhouse', count: cleaned.length };
  } catch (err) {
    return {
      ok: false,
      source: 'memory',
      count: cleaned.length,
      error: err instanceof Error ? err.message : 'ClickHouse inventory sync failed',
    };
  }
}

/**
 * Fetch the latest deduplicated product inventory rows from ClickHouse
 * (`cohost_products FINAL`) or the server's in-memory fallback map.
 *
 * @returns Source indicator and array of `ClickHouseInventoryItem` rows.
 */
export async function fetchClickHouseInventory(): Promise<{
  source: 'clickhouse' | 'memory';
  items: ClickHouseInventoryItem[];
  error?: string;
}> {
  logFunctionCall('fetchClickHouseInventory');
  if (isClickHouseConfigured()) {
    try {
      await ensureInventoryTable();
      const rawText = await queryClickHouse(
        'SELECT id, sku, name, price, stock_qty, category, buy_link, facts_count, languages, has_svg, updated_at ' +
          'FROM cohost_products FINAL ORDER BY updated_at DESC LIMIT 50 FORMAT JSON'
      );
      const parsed = JSON.parse(rawText) as { data?: Array<Partial<ClickHouseInventoryItem>> };
      const items: ClickHouseInventoryItem[] = (parsed.data ?? []).map((row) => ({
        id: String(row.id ?? ''),
        sku: String(row.sku ?? ''),
        name: String(row.name ?? ''),
        price: String(row.price ?? ''),
        stock_qty: Number(row.stock_qty ?? 0),
        category: String(row.category ?? 'Live Catalog'),
        buy_link: String(row.buy_link ?? ''),
        facts_count: Number(row.facts_count ?? 0),
        languages: String(row.languages ?? ''),
        has_svg: Number(row.has_svg ?? 0),
        updated_at: Number(row.updated_at ?? Date.now()),
      }));
      return { source: 'clickhouse', items };
    } catch (err) {
      return {
        source: 'memory',
        items: Array.from(memoryInventory.values()).sort((a, b) => b.updated_at - a.updated_at),
        error: err instanceof Error ? err.message : 'ClickHouse inventory query failed',
      };
    }
  }
  return {
    source: 'memory',
    items: Array.from(memoryInventory.values()).sort((a, b) => b.updated_at - a.updated_at),
  };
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
  {
    name: 'kind',
    type: 'LowCardinality(String)',
    comment: 'question | point | answer | blocked | redraw | voice_draw',
  },
  { name: 'viewer', type: 'String', comment: 'SHA-256 hashed viewer handle' },
  { name: 'language', type: 'LowCardinality(String)', comment: 'ISO-639-1 code' },
  { name: 'blocked', type: 'UInt8', comment: '1 if blocked by Aikido guard' },
];

/**
 * Retrieve the live ClickHouse database structure (`DESCRIBE TABLE cohost_events`),
 * event-kind totals, events/min, per-product question totals, and the latest 12
 * streaming rows for the Dashboard. Falls back honestly to memory buffer when unconfigured.
 *
 * @returns `ClickHouseOverview` snapshot.
 */
export async function fetchClickHouseOverview(): Promise<ClickHouseOverview> {
  logFunctionCall('fetchClickHouseOverview');
  const lastQueryAt = new Date().toISOString();

  const emptyCounts: Record<EventKind, number> = {
    question: 0,
    point: 0,
    answer: 0,
    blocked: 0,
    redraw: 0,
    voice_draw: 0,
    highlight: 0,
    audio_description: 0,
  };

  if (isClickHouseConfigured()) {
    try {
      await ensureClickHouseTable();
      const fiveMinAgo = Date.now() - 5 * 60 * 1000;
      const [descRaw, countsRaw, recentRaw, byProdRaw, recentRateRaw] = await Promise.all([
        queryClickHouse('DESCRIBE TABLE cohost_events FORMAT JSON'),
        queryClickHouse('SELECT kind, count() AS n FROM cohost_events GROUP BY kind FORMAT JSON'),
        queryClickHouse(
          'SELECT ts, product_id, label, kind, viewer, language, blocked FROM cohost_events ORDER BY ts DESC LIMIT 12 FORMAT JSON'
        ),
        queryClickHouse(
          "SELECT product_id, count() AS n FROM cohost_events WHERE kind = 'question' GROUP BY product_id FORMAT JSON"
        ),
        queryClickHouse(
          `SELECT count() AS n FROM cohost_events WHERE ts >= ${fiveMinAgo} FORMAT JSON`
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
      const byProdParsed = JSON.parse(byProdRaw) as {
        data?: Array<{ product_id?: string; n?: number | string }>;
      };
      const recentRateParsed = JSON.parse(recentRateRaw) as {
        data?: Array<{ n?: number | string }>;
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

      const questionsByProduct: Record<string, number> = {};
      for (const row of byProdParsed.data ?? []) {
        if (row.product_id) {
          questionsByProduct[row.product_id] = Number(row.n ?? 0);
        }
      }

      const last5mCount = Number(recentRateParsed.data?.[0]?.n ?? 0);
      const eventsPerMinute = Number((last5mCount / 5).toFixed(1));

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

      const inventory = await fetchClickHouseInventory();

      return {
        configured: true,
        source: 'clickhouse',
        tableName: 'cohost_events',
        engine: 'MergeTree',
        orderBy: '(product_id, ts)',
        totalRows,
        eventsPerMinute,
        questionsByProduct,
        lastQueryAt,
        columns,
        kindCounts,
        recentEvents,
        inventoryTableName: 'cohost_products',
        inventoryEngine: 'ReplacingMergeTree(updated_at)',
        inventoryColumns: [...INVENTORY_SCHEMA_COLUMNS],
        inventoryItems: inventory.items,
      };
    } catch {
      // Fall through cleanly to memory overview.
    }
  }

  const kindCounts: Record<EventKind, number> = { ...emptyCounts };
  const questionsByProduct: Record<string, number> = {};
  const fiveMinAgo = Date.now() - 5 * 60 * 1000;
  let last5mCount = 0;

  for (const ev of memoryEvents) {
    kindCounts[ev.kind] = (kindCounts[ev.kind] ?? 0) + 1;
    if (ev.kind === 'question' && ev.product_id) {
      questionsByProduct[ev.product_id] = (questionsByProduct[ev.product_id] ?? 0) + 1;
    }
    if (ev.ts >= fiveMinAgo) {
      last5mCount += 1;
    }
  }

  return {
    configured: isClickHouseConfigured(),
    source: 'memory',
    tableName: 'cohost_events',
    engine: 'MergeTree',
    orderBy: '(product_id, ts)',
    totalRows: memoryEvents.length,
    eventsPerMinute: Number((last5mCount / 5).toFixed(1)),
    questionsByProduct,
    lastQueryAt,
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
    inventoryTableName: 'cohost_products',
    inventoryEngine: 'ReplacingMergeTree(updated_at)',
    inventoryColumns: [...INVENTORY_SCHEMA_COLUMNS],
    inventoryItems: Array.from(memoryInventory.values()).sort(
      (a, b) => b.updated_at - a.updated_at
    ),
  };
}

