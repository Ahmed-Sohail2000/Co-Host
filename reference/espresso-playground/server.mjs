// Espresso playground — tiny local server. No dependencies, Node 18+.
// Run:  ESPRESSO_API_KEY=your_key node server.mjs   (or put the key in a .env file)
// Then open http://localhost:3013

import http from "node:http";
import { readFile } from "node:fs/promises";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const dir = path.dirname(fileURLToPath(import.meta.url));

// Minimal .env support (KEY=value lines)
const envFile = path.join(dir, ".env");
if (existsSync(envFile)) {
  for (const line of readFileSync(envFile, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}

const API = "https://ls-espresso-openai-yezmxbhcwq-ew.a.run.app/v1/chat/completions";
const KEY = process.env.ESPRESSO_API_KEY;
const PORT = Number(process.env.PORT || 3013);

if (!KEY) {
  console.error("\n  Missing ESPRESSO_API_KEY. Start with:\n  ESPRESSO_API_KEY=your_key node server.mjs\n");
  process.exit(1);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function callEspresso({ request, labels, language, photo, image }) {
  const text = String(request).slice(0, 8000);
  // Image input: sent in the standard OpenAI Chat Completions shape (text part + image_url part).
  // F13's guide (27 Nov) says image parts are refused with a 400 — this lets you test whether that changed.
  const hasImage = typeof image === "string" && /^data:image\/(png|jpeg|webp|gif);base64,/.test(image);
  const content = hasImage
    ? [{ type: "text", text }, { type: "image_url", image_url: { url: image } }]
    : text;
  const body = { model: "espresso", messages: [{ role: "user", content }] };
  if (labels) body.labels = true;
  if (language && language !== "en") body.language = language;
  if (photo) body.photo = true;

  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await fetch(API, {
      method: "POST",
      headers: { Authorization: `Bearer ${KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(300_000),
    });
    const json = await res.json().catch(() => ({}));
    if (res.status === 429 && attempt < 2) {
      await sleep((Number(res.headers.get("retry-after")) || 1) * 1000);
      continue;
    }
    if (!res.ok) {
      const e = json.error || {};
      if (hasImage) console.log("  F13 said:", JSON.stringify(e));
      return {
        ok: false, status: res.status, code: e.code || "error", message: e.message || `HTTP ${res.status}`,
        param: e.param || null,
        imageRefused: hasImage && (res.status === 400 || res.status === 413 || res.status === 422),
      };
    }
    return {
      ok: true,
      svg: json.choices?.[0]?.message?.content || "",
      photo: json.generated_image?.image?.b64_json || null,
    };
  }
  return { ok: false, status: 429, code: "rate_limit_exceeded", message: "Too many requests, try again in a second." };
}

const server = http.createServer(async (req, res) => {
  try {
    if (req.method === "GET" && (req.url === "/" || req.url === "/index.html")) {
      const html = await readFile(path.join(dir, "public", "index.html"));
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      return res.end(html);
    }
    if (req.method === "POST" && req.url === "/api/draw") {
      let raw = "";
      for await (const chunk of req) {
        raw += chunk;
        if (raw.length > 12_000_000) throw new Error("Image too large (max ~8 MB)");
      }
      const input = JSON.parse(raw || "{}");
      if (!input.request || !String(input.request).trim()) {
        res.writeHead(400, { "Content-Type": "application/json" });
        return res.end(JSON.stringify({ ok: false, message: "Type something to draw." }));
      }
      const t0 = Date.now();
      console.log(`→ ${input.request.slice(0, 80)}${input.labels ? " [labels]" : ""}${input.photo ? " [photo]" : ""}${input.language ? " [" + input.language + "]" : ""}${input.image ? " [+image " + Math.round(input.image.length / 1024) + " KB]" : ""}`);
      const out = await callEspresso(input);
      out.ms = Date.now() - t0;
      console.log(`  ${out.ok ? "✓" : "✗ " + out.code} in ${(out.ms / 1000).toFixed(1)}s`);
      res.writeHead(out.ok ? 200 : 502, { "Content-Type": "application/json" });
      return res.end(JSON.stringify(out));
    }
    res.writeHead(404);
    res.end("Not found");
  } catch (err) {
    res.writeHead(500, { "Content-Type": "application/json" });
    const msg = String(err.message || err);
    const offline = /fetch failed|ENOTFOUND|ECONNREFUSED|ETIMEDOUT|aborted|timeout/i.test(msg + (err.cause?.code || ""));
    res.end(JSON.stringify({
      ok: false,
      code: offline ? "network_error" : "server_error",
      message: offline ? "Couldn't reach F13 (check your internet, or it took over 300s). Try again." : msg,
    }));
  }
});

server.listen(PORT, () => console.log(`\n  Espresso playground → http://localhost:${PORT}\n`));
