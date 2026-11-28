// Phase 0 — Spike & measure F13 Espresso API
// Runs the 6 benchmark requests from PLAN.md, measures real latency,
// inspects <text> / <tspan> / label structure, and saves SVGs to samples/.
// Usage: node scripts/phase0-spike.mjs

import { existsSync, readFileSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const envPath = path.join(root, ".env");

if (existsSync(envPath)) {
  for (const line of readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) {
      process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
    }
  }
}

const API = "https://ls-espresso-openai-yezmxbhcwq-ew.a.run.app/v1/chat/completions";
const KEY = process.env.ESPRESSO_API_KEY;

if (!KEY) {
  console.error("Missing ESPRESSO_API_KEY in .env or environment.");
  process.exit(1);
}

const samplesDir = path.join(root, "samples");
mkdirSync(samplesDir, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const BENCHMARKS = [
  {
    id: "01-coin-diagram",
    kind: "diagram",
    request: "labelled diagram of the anatomy of a coin: obverse, reverse, rim, edge, mint mark, year, denomination, relief, field",
  },
  {
    id: "02-coin-drawing-de",
    kind: "drawing+labels(de)",
    request: "a 2 euro coin",
    labels: true,
    language: "de",
  },
  {
    id: "03-german-mints-map",
    kind: "map",
    request: "map of Germany with Berlin, Munich, Stuttgart, Karlsruhe and Hamburg marked as German euro mints",
  },
  {
    id: "04-bar-chart",
    kind: "chart(bar)",
    request: "bar chart of German 2 Euro coin mintage by mint mark in millions: A Berlin 6, D Munich 6.3, F Stuttgart 7.2, G Karlsruhe 4.2, J Hamburg 6.3",
  },
  {
    id: "05-line-chart",
    kind: "chart(line)",
    request: "line chart of 1 oz silver coin price in EUR: 2020 22, 2021 25, 2022 24, 2023 26, 2024 31, 2025 34",
  },
  {
    id: "06-flowchart",
    kind: "chart(flowchart)",
    request: "flowchart of how a coin is minted: blank metal strip, punch planchet, anneal and polish, strike with dies, quality inspection",
  },
];

async function callF13({ request, labels, language, photo, image }) {
  const content = image
    ? [{ type: "text", text: request }, { type: "image_url", image_url: { url: image } }]
    : request;
  const body = { model: "espresso", messages: [{ role: "user", content }] };
  if (labels) body.labels = true;
  if (language) body.language = language;
  if (photo) body.photo = true;

  const t0 = Date.now();
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await fetch(API, {
      method: "POST",
      headers: { Authorization: `Bearer ${KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(300_000),
    });
    const json = await res.json().catch(() => ({}));
    if (res.status === 429 && attempt < 2) {
      const wait = (Number(res.headers.get("retry-after")) || 1) * 1000;
      await sleep(wait);
      continue;
    }
    const ms = Date.now() - t0;
    if (!res.ok) {
      return { ok: false, ms, status: res.status, error: json.error || json };
    }
    return {
      ok: true,
      ms,
      svg: json.choices?.[0]?.message?.content || "",
      hasPhoto: Boolean(json.generated_image?.image?.b64_json),
    };
  }
  return { ok: false, ms: Date.now() - t0, status: 429, error: "rate_limit_exceeded" };
}

function inspectSvg(svg) {
  const textMatches = [...svg.matchAll(/<text\b[^>]*>([\s\S]*?)<\/text>/gi)];
  const tspanCount = (svg.match(/<tspan\b/gi) || []).length;
  const lineCount = (svg.match(/<line\b/gi) || []).length;
  const labels = textMatches
    .map((m) => m[1].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim())
    .filter(Boolean);
  const multiTspanTexts = textMatches.filter((m) => (m[1].match(/<tspan\b/gi) || []).length > 1).length;
  return {
    bytes: Buffer.byteLength(svg, "utf8"),
    textElements: textMatches.length,
    tspanCount,
    multiTspanTexts,
    lineCount,
    labels,
  };
}

const results = [];

console.log("Running Phase 0 F13 Espresso benchmarks (sequentially to stay well under 2 req/s)...\n");

for (const item of BENCHMARKS) {
  process.stdout.write(`→ [${item.id}] ${item.kind}... `);
  const res = await callF13(item);
  if (!res.ok) {
    console.log(`FAILED (${res.status}) in ${(res.ms / 1000).toFixed(1)}s:`, JSON.stringify(res.error));
    results.push({ ...item, ok: false, sec: +(res.ms / 1000).toFixed(1), error: res.error });
  } else {
    const outPath = path.join(samplesDir, `${item.id}.svg`);
    writeFileSync(outPath, res.svg, "utf8");
    const info = inspectSvg(res.svg);
    console.log(
      `OK in ${(res.ms / 1000).toFixed(1)}s | ${(info.bytes / 1024).toFixed(1)} KB | ` +
      `${info.textElements} <text> (${info.multiTspanTexts} multi-tspan) | ${info.lineCount} <line>`
    );
    results.push({ ...item, ok: true, sec: +(res.ms / 1000).toFixed(1), ...info });
  }
  await sleep(600);
}

// Optional image-input test using a tiny 1x1 or generated PNG if present in samples/test-coin.(png|jpg)
const testImgPath = ["test-coin.jpg", "test-coin.jpeg", "test-coin.png", "test-coin.webp"]
  .map((f) => path.join(samplesDir, f))
  .find((p) => existsSync(p));

if (testImgPath) {
  const ext = path.extname(testImgPath).slice(1).replace("jpg", "jpeg");
  const dataUri = `data:image/${ext};base64,${readFileSync(testImgPath).toString("base64")}`;
  process.stdout.write(`→ [07-image-input] using ${path.basename(testImgPath)}... `);
  const res = await callF13({
    request: "labelled diagram of this coin showing its key features",
    labels: true,
    image: dataUri,
  });
  if (!res.ok) {
    console.log(`FAILED (${res.status}) in ${(res.ms / 1000).toFixed(1)}s:`, JSON.stringify(res.error));
    results.push({ id: "07-image-input", kind: "image+labels", ok: false, sec: +(res.ms / 1000).toFixed(1), error: res.error });
  } else {
    const outPath = path.join(samplesDir, "07-image-input.svg");
    writeFileSync(outPath, res.svg, "utf8");
    const info = inspectSvg(res.svg);
    console.log(`OK in ${(res.ms / 1000).toFixed(1)}s | ${(info.bytes / 1024).toFixed(1)} KB | ${info.textElements} <text>`);
    results.push({ id: "07-image-input", kind: "image+labels", ok: true, sec: +(res.ms / 1000).toFixed(1), ...info });
  }
} else {
  console.log("\n(No samples/test-coin.{jpg,png,webp} found — skipping image-input benchmark for now.)");
}

const reportPath = path.join(samplesDir, "phase0-report.json");
writeFileSync(reportPath, JSON.stringify(results, null, 2), "utf8");

console.log("\n=== Phase 0 Summary ===");
for (const r of results) {
  console.log(
    `${r.id.padEnd(22)} | ${r.kind.padEnd(18)} | ${r.ok ? `${r.sec}s`.padEnd(7) : "FAIL".padEnd(7)} | ` +
    `${r.ok ? `${r.textElements} labels: ${r.labels.slice(0, 6).join(", ")}` : JSON.stringify(r.error)}`
  );
}
console.log(`\nSaved SVGs and report to ${samplesDir}`);
