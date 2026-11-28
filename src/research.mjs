import { tavily } from "@tavily/core";
import { generateJson } from "./llm.mjs";

const RESERVED_KEYS = new Set(["0", "1", "N"]);
const FALLBACK_KEYS = ["M", "Y", "S", "R", "E", "C", "D"];

/**
 * Searches the web via Tavily for notable buyer-facing facts about a lot.
 * @param {{ title: string, category?: string, description?: string, notes?: string }} lot
 * @returns {Promise<Array<{ title: string, url: string, content: string }>>}
 */
export async function searchLotSources(lot) {
  const apiKey = process.env.TAVILY_API_KEY;
  if (!apiKey) return [];
  const client = tavily({ apiKey });
  const query = `${lot.title} ${lot.category || ""} ${lot.notes || ""} specs features rarity authenticity`.trim();
  try {
    const res = await client.search(query, {
      maxResults: 4,
      searchDepth: "basic",
    });
    return (res.results || []).map((r) => ({
      title: r.title || r.url,
      url: r.url,
      content: String(r.content || "").slice(0, 700),
    }));
  } catch (err) {
    console.warn("Tavily search failed:", err.message);
    return [];
  }
}

/**
 * Researches a lot and extracts 2-4 traceable facts with unique hotkey letters.
 * Never invents prices from web results.
 * @param {object} lot
 * @returns {Promise<Array<{ key: string, title: string, why: string, sources: Array<{ title: string, url: string }> }>>}
 */
export async function researchLotFacts(lot) {
  const sources = await searchLotSources(lot);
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
      "- Assign each fact a single uppercase hotkey letter relevant to the fact (e.g., G=Grade/Edition, C=Collab, F=Feature, M=Mint/Material, S=Spec, R=Rarity, D=Design). NEVER use 0, 1, or N.",
      "- Return JSON: { \"facts\": [{ \"key\": \"G\", \"title\": \"CGC Pristine 10 Gold Label\", \"why\": \"One-sentence buyer-friendly explanation\", \"sourceIndices\": [1] }] }",
    ].join("\n"),
    prompt: `LOT:\nCategory: ${lot.category || "Collectible"}\nTitle: ${lot.title}\nDescription: ${lot.description || ""}\nCondition: ${lot.condition || ""}\nNotes: ${lot.notes || ""}\n\nWEB SOURCES:\n${sourceBlock}`,
  });

  const usedKeys = new Set(RESERVED_KEYS);
  const rawFacts = Array.isArray(result?.facts) ? result.facts.slice(0, 4) : [];

  return rawFacts.map((f, idx) => {
    let key = String(f.key || "").toUpperCase().replace(/[^A-Z]/g, "").slice(0, 1);
    if (!key || usedKeys.has(key)) {
      key = FALLBACK_KEYS.find((k) => !usedKeys.has(k)) || String.fromCharCode(65 + idx);
    }
    usedKeys.add(key);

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
}
