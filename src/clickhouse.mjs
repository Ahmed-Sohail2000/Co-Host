const CREATE_TABLE_SQL =
  "CREATE TABLE IF NOT EXISTS cohost_events (" +
  "ts UInt64, session String, product_id String, product_title String, " +
  "label String, kind LowCardinality(String), source LowCardinality(String), draw_ms UInt32" +
  ") ENGINE = MergeTree ORDER BY (ts, product_id)";

const INSERT_SQL = "INSERT INTO cohost_events FORMAT JSONEachRow";
const TOP_HIGHLIGHTS_SQL =
  "SELECT product_title, label, count() AS n FROM cohost_events " +
  "WHERE label != '' GROUP BY product_title, label ORDER BY n DESC LIMIT 8 FORMAT JSON";
const SUMMARY_SQL =
  "SELECT kind, count() AS n FROM cohost_events GROUP BY kind FORMAT JSON";

const memoryEvents = [];
let tableEnsured = false;

function getEndpoint() {
  let raw = (process.env.CLICKHOUSE_URL || process.env.CLICKHOUSE_HOST || "").trim();
  if (!raw || raw.includes("console.clickhouse.cloud")) return null;
  if (!raw.startsWith("http://") && !raw.startsWith("https://")) {
    raw = `https://${raw}${raw.includes(":") ? "" : ":8443"}`;
  }
  return raw.replace(/\/+$/, "");
}

function getAuthHeader() {
  const user = process.env.CLICKHOUSE_USER?.trim() || "default";
  const pass = (process.env.CLICKHOUSE_PASSWORD || process.env.CLICKHOUSE_API_KEY || "").trim();
  return `Basic ${Buffer.from(`${user}:${pass}`).toString("base64")}`;
}

/**
 * Checks whether ClickHouse Cloud HTTPS endpoint is configured.
 * @returns {boolean}
 */
export function isClickHouseConfigured() {
  return Boolean(getEndpoint());
}

async function runQuery(sql, body = "") {
  const base = getEndpoint();
  if (!base) throw new Error("CLICKHOUSE_URL not configured");
  const url = `${base}/?query=${encodeURIComponent(sql)}`;
  const res = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: getAuthHeader(),
      "Content-Type": "text/plain; charset=utf-8",
    },
    body,
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) {
    const msg = await res.text().catch(() => "");
    throw new Error(`ClickHouse HTTP ${res.status}: ${msg.slice(0, 140)}`);
  }
  return res.text();
}

async function ensureTable() {
  if (tableEnsured) return;
  await runQuery(CREATE_TABLE_SQL);
  tableEnsured = true;
}

/**
 * Records a live-show telemetry event into ClickHouse Cloud (or in-memory buffer if unconfigured).
 * Non-blocking and safe to call fire-and-forget from live endpoints.
 * @param {{ product_id?: string, product_title?: string, label?: string, kind: string, source?: string, draw_ms?: number }} ev
 */
export async function recordEvent(ev) {
  const row = {
    ts: Date.now(),
    session: "live-show",
    product_id: String(ev.product_id || "").slice(0, 80),
    product_title: String(ev.product_title || "").slice(0, 140),
    label: String(ev.label || "").slice(0, 120),
    kind: String(ev.kind || "air").slice(0, 40),
    source: String(ev.source || "console").slice(0, 40),
    draw_ms: Math.max(0, Math.round(Number(ev.draw_ms) || 0)),
  };

  memoryEvents.unshift(row);
  if (memoryEvents.length > 500) memoryEvents.length = 500;

  if (!isClickHouseConfigured()) return { ok: true, backend: "memory" };
  try {
    await ensureTable();
    await runQuery(INSERT_SQL, JSON.stringify(row) + "\n");
    return { ok: true, backend: "clickhouse" };
  } catch (err) {
    console.warn("ClickHouse insert failed (kept in memory):", err.message);
    return { ok: false, backend: "memory", error: err.message };
  }
}

/**
 * Queries real-time top highlights and event counts from ClickHouse Cloud (with memory fallback).
 * @returns {Promise<{ configured: boolean, backend: string, totalEvents: number, byKind: Record<string, number>, topHighlights: Array<{ product_title: string, label: string, n: number }>, recent: object[] }>}
 */
export async function getAnalyticsSummary() {
  if (isClickHouseConfigured()) {
    try {
      await ensureTable();
      const [topRaw, sumRaw] = await Promise.all([runQuery(TOP_HIGHLIGHTS_SQL), runQuery(SUMMARY_SQL)]);
      const topData = JSON.parse(topRaw)?.data || [];
      const sumData = JSON.parse(sumRaw)?.data || [];
      const byKind = {};
      let totalEvents = 0;
      for (const r of sumData) {
        const n = Number(r.n || 0);
        byKind[r.kind] = n;
        totalEvents += n;
      }
      return {
        configured: true,
        backend: "clickhouse",
        totalEvents,
        byKind,
        topHighlights: topData.map((r) => ({
          product_title: String(r.product_title || ""),
          label: String(r.label || ""),
          n: Number(r.n || 0),
        })),
        recent: memoryEvents.slice(0, 8),
      };
    } catch (err) {
      console.warn("ClickHouse query failed (using memory):", err.message);
    }
  }

  const byKind = {};
  const counts = new Map();
  for (const ev of memoryEvents) {
    byKind[ev.kind] = (byKind[ev.kind] || 0) + 1;
    if (ev.label) {
      const k = `${ev.product_title}::${ev.label}`;
      const cur = counts.get(k) || { product_title: ev.product_title, label: ev.label, n: 0 };
      cur.n += 1;
      counts.set(k, cur);
    }
  }
  return {
    configured: isClickHouseConfigured(),
    backend: "memory",
    totalEvents: memoryEvents.length,
    byKind,
    topHighlights: [...counts.values()].sort((a, b) => b.n - a.n).slice(0, 8),
    recent: memoryEvents.slice(0, 8),
  };
}

/**
 * Probes ClickHouse Cloud connectivity via SELECT 1 FORMAT JSON.
 * @returns {Promise<{ ok: boolean, configured: boolean }>}
 */
export async function checkClickHouseHealth() {
  if (!isClickHouseConfigured()) return { ok: false, configured: false };
  try {
    await runQuery("SELECT 1 FORMAT JSON");
    return { ok: true, configured: true };
  } catch {
    return { ok: false, configured: true };
  }
}
