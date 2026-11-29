import { generateJson } from "./llm.mjs";

/**
 * Turns a lot and its researched facts into a single F13 Espresso API request.
 * Uses Phase 0 learnings: drawings always pass labels: true; charts & maps are fast and self-labelled.
 * @param {object} lot
 * @param {Array<{ key: string, title: string, why: string }>} facts
 * @param {{ language?: string, hasImage?: boolean }} [opts]
 * @returns {Promise<{ kind: string, request: string, labels: boolean, language: string, photo: boolean }>}
 */
export async function writeF13Request(lot, facts, opts = {}) {
  const language = opts.language || "en";
  const hasImage = Boolean(opts.hasImage);

  const result = await generateJson({
    system: [
      "You write prompts for the F13 Espresso vector graphics (SVG) API.",
      "F13 supports 4 kinds chosen strictly by wording:",
      "1. drawing (e.g. 'a red Lightning McQueen Crocs clog, side view' or 'a black outdoor smart security camera') — MUST set labels: true so F13 names parts as <text> labels.",
      "2. map (e.g. 'map of Germany with Hamburg, Berlin, Munich, Stuttgart and Karlsruhe marked') — very fast (~4s).",
      "3. chart (e.g. 'bar chart of ...: A 10, B 20' or 'flowchart of ...') — very fast (~2s).",
      "4. diagram (textbook diagram; still set labels: true as safety net).",
      hasImage
        ? "A real photo of the seller's product IS attached as image input. Ask F13 to draw ONLY the isolated product on a clean white background (NO human model, NO person, NO face, NO hands) with its key product parts labelled."
        : "No photo is attached. Describe ONLY the isolated product on a clean white background (NO human model, NO person, NO hands) so F13 labels only product parts.",
      "Keep the request concise (1-2 sentences). Return JSON: { \"kind\": \"drawing|diagram|map|chart\", \"request\": \"...\", \"labels\": true|false }",
    ].join("\n"),
    prompt: `CATEGORY: ${lot.category || "Product"}\nLOT: ${lot.title}\nDescription: ${lot.description || ""}\nLanguage for labels: ${language}\nFACTS:\n${facts.map((f) => `- [${f.key}] ${f.title}: ${f.why}`).join("\n")}`,
  });

  const kind = ["drawing", "diagram", "map", "chart"].includes(result?.kind) ? result.kind : "drawing";
  return {
    kind,
    request: String(result?.request || `a ${lot.title}`).trim(),
    labels: kind === "drawing" || kind === "diagram" ? true : Boolean(result?.labels),
    language,
    photo: false,
  };
}

/**
 * Constrained mapping: maps each fact hotkey ONLY to an exact label extracted from the SVG.
 * Never invents labels; omits keys that have no reasonable match.
 * @param {Array<{ key: string, title: string, why: string }>} facts
 * @param {string[]} extractedLabels
 * @returns {Promise<Record<string, string>>}
 */
export async function mapFactsToLabels(facts, extractedLabels) {
  if (!facts.length || !extractedLabels.length) return {};

  const result = await generateJson({
    system: [
      "You map product facts to exact <text> labels extracted from an SVG.",
      "STRICT RULE: You may ONLY choose label strings verbatim from the provided EXTRACTED_LABELS array.",
      "If a fact does not match any extracted label, omit its key or set it to null. NEVER invent a label.",
      "Return JSON: { \"mapping\": { \"1\": \"exact label from list\", ... } }",
    ].join("\n"),
    prompt: `FACTS:\n${facts.map((f) => `${f.key}: ${f.title} (${f.why})`).join("\n")}\n\nEXTRACTED_LABELS:\n${JSON.stringify(extractedLabels)}`,
    temperature: 0,
  });

  const validSet = new Set(extractedLabels);
  const out = {};
  const mapping = result?.mapping && typeof result.mapping === "object" ? result.mapping : {};
  for (const fact of facts) {
    const chosen = mapping[fact.key];
    if (typeof chosen === "string" && validSet.has(chosen)) {
      out[fact.key] = chosen;
    }
  }
  return out;
}

/**
 * Decides whether a live seller question matches a card in library.json, or writes a fast F13 request.
 * @param {string} question
 * @param {Array<{ id: string, title: string, tags?: string[], kind?: string }>} library
 * @returns {Promise<{ matchId: string|null, title: string, kind: string, request: string, labels: boolean, language: string }>}
 */
export async function routeLiveAsk(question, library) {
  const libSummary = library.map((c) => ({ id: c.id, title: c.title, tags: c.tags || [], kind: c.kind }));

  const result = await generateJson({
    system: [
      "You are Co-host, a live-shopping AI visual assistant for a Whatnot seller across any product category.",
      "First check LIBRARY: if an existing card clearly answers the seller's live request, return its exact id as matchId.",
      "Otherwise set matchId to null and write a concise, concrete, LIVE-FAST F13 Espresso request.",
      "IMPORTANT: If the seller's input is conversational or vague (e.g. from voice STT), ALWAYS turn it into a concrete drawable graphic (a map, bar/line chart, flowchart, or labelled product drawing) so F13 never rejects it with 422.",
      "Tip for speed: prefer 'map of ...', 'bar chart of ...', 'line chart of ...', or 'flowchart of ...' when appropriate (~2-4s); use a drawing with labels: true for physical products (~7-16s).",
      "Return JSON: { \"matchId\": \"id or null\", \"title\": \"Short card title\", \"kind\": \"map|chart|diagram|drawing\", \"request\": \"...\", \"labels\": true|false, \"language\": \"en|de\" }",
    ].join("\n"),
    prompt: `SELLER LIVE REQUEST: ${question}\n\nLIBRARY:\n${JSON.stringify(libSummary, null, 2)}`,
    temperature: 0.1,
  });

  const matched = library.find((c) => c.id === result?.matchId);
  if (matched) {
    return { matchId: matched.id, title: matched.title, kind: matched.kind || "diagram", request: matched.request || "", labels: false, language: "en" };
  }
  const kind = ["map", "chart", "diagram", "drawing"].includes(result?.kind) ? result.kind : "drawing";
  return {
    matchId: null,
    title: String(result?.title || question).slice(0, 60),
    kind,
    request: String(result?.request || question).trim(),
    labels: kind === "drawing" || kind === "diagram" ? true : Boolean(result?.labels),
    language: result?.language === "de" ? "de" : "en",
  };
}
