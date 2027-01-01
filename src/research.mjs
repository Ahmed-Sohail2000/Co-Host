import { tavily } from "@tavily/core";
import { generateJson, verifyPhotoMatchesProduct } from "./llm.mjs";

const RESERVED_KEYS = new Set(["0", "1", "N"]);
const FALLBACK_KEYS = ["M", "Y", "S", "R", "E", "C", "D"];

/**
 * Fast Tavily web search for live Ask Co-host (Text, Voice, Snap) to gather
 * product descriptions/specs AND candidate studio web images before Gemini optimizes the prompt.
 * @param {string} queryText
 * @returns {Promise<{ sources: Array<{ title: string, url: string, content: string }>, images: string[] }>}
 */
export async function searchLiveQuery(queryText) {
  const apiKey = process.env.TAVILY_API_KEY;
  const cleaned = String(queryText || "").trim();
  if (!apiKey || !cleaned) return { sources: [], images: [] };
  const client = tavily({ apiKey });
  try {
    const res = await client.search(cleaned, {
      maxResults: 4,
      searchDepth: "basic",
      includeImages: true,
    });
    const sources = (res.results || []).map((r) => ({
      title: r.title || r.url,
      url: r.url,
      content: String(r.content || "").slice(0, 600),
    }));
    const images = (res.images || [])
      .map((img) => (typeof img === "string" ? img : img?.url))
      .filter((u) => typeof u === "string" && /^https?:\/\//i.test(u))
      .slice(0, 4);
    return { sources, images };
  } catch (err) {
    console.warn("Tavily live search failed:", err.message);
    return { sources: [], images: [] };
  }
}

/**
 * Searches the web via Tavily for notable buyer-facing facts AND candidate product images.
 * @param {{ title: string, category?: string, description?: string, notes?: string }} lot
 * @returns {Promise<{ sources: Array<{ title: string, url: string, content: string }>, images: string[] }>}
 */
export async function searchLotSources(lot) {
  const apiKey = process.env.TAVILY_API_KEY;
  if (!apiKey) return { sources: [], images: [] };
  const client = tavily({ apiKey });
  const query = `${lot.title} ${lot.category || ""} ${lot.notes || ""} specs features rarity authenticity`.trim();
  try {
    const res = await client.search(query, {
      maxResults: 4,
      searchDepth: "basic",
      includeImages: true,
    });
    const sources = (res.results || []).map((r) => ({
      title: r.title || r.url,
      url: r.url,
      content: String(r.content || "").slice(0, 700),
    }));
    const images = (res.images || [])
      .map((img) => (typeof img === "string" ? img : img?.url))
      .filter((u) => typeof u === "string" && /^https?:\/\//i.test(u))
      .slice(0, 4);
    return { sources, images };
  } catch (err) {
    console.warn("Tavily search failed:", err.message);
    return { sources: [], images: [] };
  }
}

/**
 * Downloads the first valid Tavily product image that passes the Gemini Vision guardrail.
 * Returns a base64 data URI ready for F13 multimodal input, or null if none verify.
 * @param {object} lot
 * @param {string[]} imageUrls
 * @returns {Promise<string|null>}
 */
export async function fetchVerifiedReferenceImage(lot, imageUrls = []) {
  for (const url of imageUrls.slice(0, 3)) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(6000) });
      if (!res.ok) continue;
      const ct = (res.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
      if (!["image/jpeg", "image/png"].includes(ct)) continue;
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.byteLength < 8_000 || buf.byteLength > 600_000) continue;
      const dataUri = `data:${ct};base64,${buf.toString("base64")}`;
      const check = await verifyPhotoMatchesProduct(lot, dataUri);
      if (check.matches) return dataUri;
    } catch {
      // try next candidate image
    }
  }
  return null;
}

/**
 * Researches a lot and extracts 2-4 traceable facts with unique hotkey letters, plus candidate reference images.
 * Never invents prices from web results.
 * @param {object} lot
 * @returns {Promise<{ facts: Array<{ key: string, title: string, why: string, sources: Array<{ title: string, url: string }> }>, images: string[] }>}
 */
export async function researchLotFacts(lot) {
  const { sources, images } = await searchLotSources(lot);
  const sourceBlock = sources.length
    ? sources.map((s, i) => `[${i + 1}] ${s.title} (${s.url})\n${s.content}`).join("\n\n")
    : "No external web sources returned. Use only details explicitly stated in the lot description.";

  const result = await generateJson({
    system: [
      "You are a live-shopping product research assistant for a Whatnot seller.",
      "Extract 2 to 4 short, buyer-friendly, verifiable facts about the lot (e.g., rarity/edition/grading, key visual detail, standout tech/material feature, or collab/origin).",
      "STRICT RULES:",
      "- Never invent or guess market prices or auction values from web search.",
      "- Every fact must cite source indices from the provided sources (or empty sources array if taken directly from the seller's lot text).",
      "- Assign each fact sequential numeric hotkey keys: \"1\", \"2\", \"3\", \"4\".",
      "- Return JSON: { \"facts\": [{ \"key\": \"1\", \"title\": \"CGC Pristine 10 Gold Label\", \"why\": \"One-sentence buyer-friendly explanation\", \"sourceIndices\": [1] }] }",
    ].join("\n"),
    prompt: `PRODUCT:\nCategory: ${lot.category || "Collectible"}\nTitle: ${lot.title}\nDescription: ${lot.description || ""}\nCondition: ${lot.condition || ""}\nNotes: ${lot.notes || ""}\n\nWEB SOURCES:\n${sourceBlock}`,
  });

  const rawFacts = Array.isArray(result?.facts) ? result.facts.slice(0, 4) : [];

  const facts = rawFacts.map((f, idx) => {
    const key = String(idx + 1);

    const factSources = (Array.isArray(f.sourceIndices) ? f.sourceIndices : [])
      .map((n) => sources[Number(n) - 1])
      .filter(Boolean)
      .map((s) => ({ title: s.title, url: s.url }));

    return {
      key,
      title: String(f.title || "Notable feature").trim(),
      why: String(f.why || "").trim(),
      sources: factSources,
    };
  });

  return { facts, images };
}
