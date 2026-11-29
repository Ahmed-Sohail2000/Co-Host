/**
 * Gemini Function Calling (Tool Calling) Agent for F13 Espresso & Live Q&A
 *
 * Feature Overview:
 * Gives Gemini structured `@google/genai` `FunctionDeclaration` tools during
 * live shopping so the model can autonomously choose the best real-time action
 * for a viewer's question:
 * 1. `f13_draw_diagram`: Invokes F13 Espresso (`POST /api/draw`) whenever a
 *    viewer asks for a new custom diagram, cutaway, zoomed-in schematic, size
 *    comparison, or visual explainer that is not yet drawn on stream.
 * 2. `highlight_product_part`: Highlights an exact labelled part from the active
 *    F13 SVG scene graph and delivers a <= 20-word grounded answer.
 * 3. `search_product_specs`: Triggers Tavily web verification when the seller's
 *    fact sheet does not cover the asked-about specification.
 *
 * All returned tool arguments are sanitized, length-capped, and validated
 * against the deterministic SVG scene graph before reaching the host panel.
 *
 * Use Cases:
 * - Demonstrating genuine Gemini Function Calling driving F13 vector generation
 *   live on stream ("Draw a labelled cutaway of the laptop pocket & straps").
 * - Recording exact tool-call traces (`f13_draw_diagram(...)`) in the Whatnot-
 *   style live broadcast feed for jury inspection.
 */

import { type FunctionDeclaration, ThinkingLevel, Type } from '@google/genai';
import { APP_CONFIG } from '../config/appConfig.ts';
import { cleanText } from '../services/chatSecurity.ts';
import { validateAnswerAgainstScene } from '../services/responseValidators.ts';
import type { SceneForAI, SupportedLang, ToolRouteResult } from '../types/cohost';
import { logFunctionCall } from '../utils/logger.ts';
import { runGeminiGenerateContent } from './geminiClient.ts';

const VALID_LANGS: readonly SupportedLang[] = ['en', 'de', 'tr', 'ar', 'fr', 'es'];

/**
 * Gemini FunctionDeclaration: generate a new labelled F13 vector diagram on demand.
 */
export const f13DrawDiagramDeclaration: FunctionDeclaration = {
  name: 'f13_draw_diagram',
  description:
    'Generate a brand-new labelled F13 Espresso SVG vector diagram or cutaway illustration ' +
    'when a viewer explicitly asks to draw, visualize, compare size, show a cutaway/cross-section, ' +
    'or generate a new diagram of the product or one of its parts.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      request: {
        type: Type.STRING,
        description:
          'Concise visual drawing prompt for F13 Espresso (e.g. "labelled cutaway diagram of a leather backpack showing 15-inch padded laptop pocket and ergonomic straps").',
      },
      labels: {
        type: Type.BOOLEAN,
        description: 'Whether F13 should include crisp leader-line part labels (usually true).',
      },
      language: {
        type: Type.STRING,
        description: 'Language code for the diagram labels: en, de, tr, ar, fr, or es.',
      },
      reason: {
        type: Type.STRING,
        description: 'Short <= 16-word spoken caption explaining what the new F13 diagram shows.',
      },
    },
    required: ['request', 'labels', 'language', 'reason'],
  },
};

/**
 * Gemini FunctionDeclaration: spotlight an existing part on the current F13 SVG overlay.
 */
export const highlightProductPartDeclaration: FunctionDeclaration = {
  name: 'highlight_product_part',
  description:
    'Highlight an existing exact label on the currently displayed F13 SVG product overlay ' +
    'and answer the viewer in <= 20 words using ONLY the seller facts and scene graph.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      labelText: {
        type: Type.STRING,
        description:
          'Exact label text copied verbatim from scene.labels, or empty string if no single part applies.',
      },
      answer: {
        type: Type.STRING,
        description:
          'Concise spoken answer (<= 20 words) in the viewer language grounded strictly in seller facts.',
      },
      needsWebCheck: {
        type: Type.BOOLEAN,
        description: 'True only if seller facts do not cover this question and Tavily web check is needed.',
      },
    },
    required: ['labelText', 'answer', 'needsWebCheck'],
  },
};

/**
 * Gemini FunctionDeclaration: run a Tavily web spec lookup when seller facts are insufficient.
 */
export const searchProductSpecsDeclaration: FunctionDeclaration = {
  name: 'search_product_specs',
  description:
    'Search the web via Tavily when the viewer asks for external specifications, comparisons, ' +
    'airline sizing rules, or typical weights not listed in the seller fact sheet.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      query: {
        type: Type.STRING,
        description: 'Focused search query combining product type and specification question.',
      },
      labelText: {
        type: Type.STRING,
        description: 'Optional exact label from scene.labels related to the question, or empty string.',
      },
      fallbackAnswer: {
        type: Type.STRING,
        description: 'Short <= 20-word safe fallback answer if web search returns no results.',
      },
    },
    required: ['query', 'fallbackAnswer'],
  },
};

export const COHOST_TOOL_DECLARATIONS: FunctionDeclaration[] = [
  f13DrawDiagramDeclaration,
  highlightProductPartDeclaration,
  searchProductSpecsDeclaration,
];

/**
 * Normalize an untrusted language code into one of Co-Host's 6 supported codes.
 *
 * @param raw - Untrusted language code candidate.
 * @param fallback - Viewer's current language code.
 * @returns Validated `SupportedLang`.
 */
function normalizeLang(raw: unknown, fallback: SupportedLang): SupportedLang {
  const lowered = String(raw ?? '')
    .trim()
    .toLowerCase() as SupportedLang;
  return VALID_LANGS.includes(lowered) ? lowered : fallback;
}

/**
 * Pure deterministic parser & validator converting a raw Gemini `functionCall`
 * into a safe, scene-grounded `ToolRouteResult`. Exported for unit testing.
 *
 * @param call - Raw `{ name, args }` returned by `response.functionCalls?.[0]`.
 * @param scene - Deterministic `SceneForAI` for exact label validation.
 * @param viewerLang - Viewer language fallback.
 * @param fallbackText - Optional model text response if no function call was emitted.
 * @returns Validated `ToolRouteResult`.
 */
export function parseF13ToolCall(
  call: { name?: string; args?: Record<string, unknown> } | null | undefined,
  scene: SceneForAI,
  viewerLang: SupportedLang,
  fallbackText?: string
): ToolRouteResult {
  logFunctionCall('parseF13ToolCall', {
    toolName: call?.name ?? null,
    sceneLabels: scene.labels.length,
    viewerLang,
  });

  const args = (call?.args && typeof call.args === 'object' ? call.args : {}) as Record<
    string,
    unknown
  >;

  if (call?.name === 'f13_draw_diagram') {
    const request = cleanText(args.request, 260);
    const reason =
      cleanText(args.reason, 180) || 'Drawing a custom labelled F13 diagram for you now.';
    const language = normalizeLang(args.language, viewerLang);
    const labels = args.labels !== false;

    if (request) {
      return {
        action: 'f13_draw',
        toolName: 'f13_draw_diagram',
        toolArgs: { request, labels, language, reason },
        f13Request: { request, labels, language, reason },
        labelText: null,
        answer: reason,
        needsWebCheck: false,
        searchQuery: null,
      };
    }
  }

  if (call?.name === 'search_product_specs') {
    const query = cleanText(args.query, 200);
    const rawLabel = cleanText(args.labelText, 120) || null;
    const validated = validateAnswerAgainstScene(
      {
        labelText: rawLabel,
        answer: cleanText(args.fallbackAnswer, 200) || 'Checking verified web sources for you.',
        needsWebCheck: true,
      },
      scene
    );
    return {
      action: 'web_search',
      toolName: 'search_product_specs',
      toolArgs: { query, labelText: validated.labelText },
      f13Request: null,
      labelText: validated.labelText,
      answer: validated.answer,
      needsWebCheck: true,
      searchQuery: query || null,
    };
  }

  if (call?.name === 'highlight_product_part') {
    const validated = validateAnswerAgainstScene(
      {
        labelText: cleanText(args.labelText, 120) || null,
        answer: cleanText(args.answer, 220),
        needsWebCheck: Boolean(args.needsWebCheck),
      },
      scene
    );
    return {
      action: validated.needsWebCheck ? 'web_search' : 'highlight',
      toolName: 'highlight_product_part',
      toolArgs: {
        labelText: validated.labelText,
        needsWebCheck: validated.needsWebCheck,
      },
      f13Request: null,
      labelText: validated.labelText,
      answer: validated.answer,
      needsWebCheck: validated.needsWebCheck,
      searchQuery: null,
    };
  }

  const safeText =
    cleanText(fallbackText, 220) ||
    'Please ask the host for details—I only state verified seller facts.';
  return {
    action: 'answer',
    toolName: null,
    toolArgs: null,
    f13Request: null,
    labelText: null,
    answer: safeText,
    needsWebCheck: false,
    searchQuery: null,
  };
}

/**
 * Invoke Gemini 4 Hydrogen with live Function Calling tools (`f13_draw_diagram`,
 * `highlight_product_part`, `search_product_specs`) to decide whether to draw a
 * brand-new F13 vector diagram, spotlight an existing SVG part, or fact-check
 * via Tavily.
 *
 * @param params - Product details, viewer question, language, facts, and `SceneForAI`.
 * @returns Validated `ToolRouteResult`.
 */
export async function runF13ToolAgent(params: {
  productName: string;
  price: string;
  question: string;
  language: SupportedLang;
  facts: string[];
  scene: SceneForAI;
}): Promise<ToolRouteResult> {
  logFunctionCall('runF13ToolAgent', {
    productName: params.productName,
    language: params.language,
    labelCount: params.scene.labels.length,
    factCount: params.facts.length,
  });

  const response = await runGeminiGenerateContent('f13-tool-agent', {
    model: APP_CONFIG.gemini.model,
    contents: JSON.stringify({
      product: params.productName,
      price: params.price,
      viewerLanguage: params.language,
      question: params.question,
      sellerFacts: params.facts,
      sceneLabels: params.scene.labels.map((l) => l.text),
    }),
    config: {
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      tools: [{ functionDeclarations: COHOST_TOOL_DECLARATIONS }],
      systemInstruction:
        'You are Co-Host, a live-shopping AI host with real API tools. Always call EXACTLY ONE tool to handle the viewer request:\n' +
        '1. Call `f13_draw_diagram` ONLY when the viewer explicitly asks to draw, visualize, sketch, illustrate, compare visually, or show a cutaway/cross-section/diagram.\n' +
        '2. Call `search_product_specs` when the viewer asks a factual spec/weight/sizing question NOT answered by sellerFacts.\n' +
        '3. Otherwise call `highlight_product_part` using an exact labelText from sceneLabels (or "" if none fits) and a grounded <= 20-word answer in viewerLanguage.\n' +
        'NEVER invent prices or features outside sellerFacts.',
    },
  });

  const firstCall = response.functionCalls?.[0];
  return parseF13ToolCall(
    firstCall
      ? {
          name: firstCall.name,
          args: (firstCall.args as Record<string, unknown> | undefined) ?? {},
        }
      : null,
    params.scene,
    params.language,
    response.text
  );
}
