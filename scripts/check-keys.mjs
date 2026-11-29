// Live check of every partner API key in .env. Prints OK / FAIL per service; never prints keys.
// Usage: npm run check:keys
import { loadEnv } from "../src/env.mjs";
import { checkEspressoKey } from "../src/f13.mjs";
import { checkClickHouseHealth } from "../src/clickhouse.mjs";

loadEnv();
const TIMEOUT = 15_000;

/** F13 Espresso: GET /v1/models with the bearer key. */
async function f13() {
  if (!process.env.ESPRESSO_API_KEY) return [false, "ESPRESSO_API_KEY missing"];
  const r = await checkEspressoKey();
  return [r.ok, r.ok ? "key valid" : `HTTP ${r.status} (401 = expired, keys last 48 h)`];
}

/** Gemini: one tiny generateContent call on the configured model. */
async function gemini() {
  if (!process.env.GEMINI_API_KEY) return [false, "GEMINI_API_KEY missing"];
  const { GoogleGenAI } = await import("@google/genai");
  const model = process.env.GEMINI_MODEL || "gemini-3-flash-preview";
  const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
  const res = await ai.models.generateContent({ model, contents: "Reply with OK." });
  return [Boolean(res.text), `model ${model} answered`];
}

/** Tavily: one basic search with a single result. */
async function tavilyCheck() {
  if (!process.env.TAVILY_API_KEY) return [false, "TAVILY_API_KEY missing"];
  const { tavily } = await import("@tavily/core");
  const res = await tavily({ apiKey: process.env.TAVILY_API_KEY }).search("Deutsche Mark mint mark J", { maxResults: 1 });
  return [Array.isArray(res.results), `${res.results?.length ?? 0} result(s)`];
}

/** Gradium: open the realtime STT WebSocket with the key, then close it. */
async function gradium() {
  const key = process.env.GRADIUM_API_KEY?.trim();
  if (!key) return [false, "GRADIUM_API_KEY missing"];
  const url = process.env.GRADIUM_ASR_URL?.trim() || "wss://api.gradium.ai/api/speech/asr";
  return new Promise((resolve) => {
    const ws = new WebSocket(url, { headers: { "x-api-key": key } });
    const t = setTimeout(() => { try { ws.close(); } catch {} resolve([false, "timeout"]); }, TIMEOUT);
    ws.onopen = () => { clearTimeout(t); ws.close(); resolve([true, "WebSocket accepted the key"]); };
    ws.onerror = (e) => { clearTimeout(t); resolve([false, `connection refused (${e?.message || "check key"})`]); };
  });
}

/** ClickHouse Cloud: SELECT 1 over HTTPS. */
async function clickhouse() {
  const r = await checkClickHouseHealth();
  if (!r.configured) return [false, "CLICKHOUSE_URL missing (optional: falls back to in-memory)"];
  return [r.ok, r.ok ? "SELECT 1 ok" : "query failed (check URL / user / password)"];
}

const checks = { "F13 Espresso": f13, Gemini: gemini, Tavily: tavilyCheck, Gradium: gradium, ClickHouse: clickhouse };
let failed = 0;
for (const [name, fn] of Object.entries(checks)) {
  let ok, info;
  try {
    [ok, info] = await Promise.race([fn(), new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), TIMEOUT))]);
  } catch (err) {
    ok = false; info = String(err?.message || err).slice(0, 160);
  }
  if (!ok) failed++;
  console.log(`${ok ? "OK  " : "FAIL"}  ${name.padEnd(13)} ${info}`);
}
console.log(failed ? `\n${failed} service(s) need attention.` : "\nAll partner APIs connected.");
process.exit(failed ? 1 : 0);
