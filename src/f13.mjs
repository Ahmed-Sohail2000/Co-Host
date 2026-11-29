const API_URL = "https://ls-espresso-openai-yezmxbhcwq-ew.a.run.app/v1/chat/completions";
const MODELS_URL = "https://ls-espresso-openai-yezmxbhcwq-ew.a.run.app/v1/models";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let lastCallAt = 0;

/**
 * Extracts all non-empty <text> labels from an F13 SVG document.
 * @param {string} svg
 * @returns {string[]}
 */
export function extractSvgLabels(svg) {
  if (!svg || typeof svg !== "string") return [];
  const matches = [...svg.matchAll(/<text\b[^>]*>([\s\S]*?)<\/text>/gi)];
  const seen = new Set();
  const labels = [];
  for (const m of matches) {
    const clean = m[1]
      .replace(/<[^>]+>/g, " ")
      .replace(/&amp;/g, "&")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/\s+/g, " ")
      .trim();
    if (clean && !seen.has(clean)) {
      seen.add(clean);
      labels.push(clean);
    }
  }
  return labels;
}

/**
 * Calls the F13 Espresso API (server-side only) with rate limiting (<= 2 req/s) and safe retries.
 * @param {{ request: string, labels?: boolean, language?: string, photo?: boolean, image?: string }} opts
 * @returns {Promise<{ ok: boolean, svg?: string, photo?: string|null, labels?: string[], ms: number, status?: number, code?: string, message?: string }>}
 */
export async function callEspresso({ request, labels = false, language, photo = false, image }) {
  const key = process.env.ESPRESSO_API_KEY;
  if (!key) {
    return { ok: false, ms: 0, status: 401, code: "missing_api_key", message: "ESPRESSO_API_KEY is not set." };
  }

  // Enforce <= 2 requests/second spacing
  const waitGap = Math.max(0, 550 - (Date.now() - lastCallAt));
  if (waitGap > 0) await sleep(waitGap);
  lastCallAt = Date.now();

  const text = String(request || "").slice(0, 8000);
  let hasImage = typeof image === "string" && /^data:image\/(png|jpeg|webp|gif);base64,/.test(image);

  const buildBody = (useImg) => {
    const content = useImg
      ? [{ type: "text", text }, { type: "image_url", image_url: { url: image } }]
      : text;
    const body = { model: "espresso", messages: [{ role: "user", content }] };
    if (labels) body.labels = true;
    if (language && language !== "en") body.language = language;
    if (photo) body.photo = true;
    return body;
  };

  const t0 = Date.now();
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(API_URL, {
        method: "POST",
        headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
        body: JSON.stringify(buildBody(hasImage)),
        signal: AbortSignal.timeout(300_000),
      });
      const json = await res.json().catch(() => ({}));
      if (res.status === 429 && attempt < 2) {
        await sleep((Number(res.headers.get("retry-after")) || 1) * 1000);
        continue;
      }
      // If a multimodal image request fails (e.g. bad/oversized web photo), retry cleanly text-only!
      if (!res.ok && hasImage && [400, 413, 422, 502, 504].includes(res.status) && attempt < 2) {
        console.warn(`F13 image request returned ${res.status}; falling back to text-only.`);
        hasImage = false;
        await sleep(700);
        continue;
      }
      if ((res.status === 502 || res.status === 504) && attempt === 0) {
        await sleep(1000);
        continue;
      }
      const ms = Date.now() - t0;
      if (!res.ok) {
        const e = json.error || {};
        return { ok: false, ms, status: res.status, code: e.code || "error", message: e.message || `HTTP ${res.status}` };
      }
      const svg = json.choices?.[0]?.message?.content || "";
      return {
        ok: true,
        ms,
        svg,
        photo: json.generated_image?.image?.b64_json || null,
        labels: extractSvgLabels(svg),
      };
    } catch (err) {
      if (attempt === 0) {
        await sleep(1000);
        continue;
      }
      return { ok: false, ms: Date.now() - t0, status: 500, code: "network_error", message: String(err.message || err) };
    }
  }
  return { ok: false, ms: Date.now() - t0, status: 502, code: "generation_failed", message: "F13 request failed after retry." };
}

/**
 * Checks whether the configured F13 Espresso API key is valid via GET /v1/models.
 * @returns {Promise<{ ok: boolean, status?: number }>}
 */
export async function checkEspressoKey() {
  const key = process.env.ESPRESSO_API_KEY;
  if (!key) return { ok: false, status: 401 };
  try {
    const res = await fetch(MODELS_URL, {
      headers: { Authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(8000),
    });
    return { ok: res.ok, status: res.status };
  } catch {
    return { ok: false, status: 0 };
  }
}
