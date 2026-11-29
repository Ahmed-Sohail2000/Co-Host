/**
 * Frontier Gemini Prompt Curator for F13 Espresso Vector Overlays
 *
 * Feature Overview:
 * Uses Google's frontier Gemini model (`gemini-4-hydrogen`) to translate rough
 * seller notes, product specs, or a captured reference image into a clean,
 * high-precision F13 Espresso prompt following the official F13 "How to ask"
 * rules:
 * - Selects the optimal visual category (`drawing`, `diagram`, `chart`, or `map`).
 * - Writes an unambiguous, concrete visual prompt with crisp callout part names
 *   so F13 outputs legible `<text>` labels and clean leader lines.
 * - Recommends target `language` (validated against all 55 F13 language codes),
 *   `labels: true`, and `photo: boolean` (1:1 photo cross-fade support).
 *
 * Use Cases:
 * - Letting sellers type a short product idea or upload a photo and click
 *   "Curate with Gemini" before sending to F13 Espresso.
 * - Guaranteeing clean, broadcast-legible SVG labels in any of F13's 55 languages.
 */

import { ThinkingLevel, Type } from '@google/genai';
import { APP_CONFIG } from '../config/appConfig.ts';
import { cleanText } from '../services/chatSecurity.ts';
import type {
  CuratedF13PromptResult,
  F13DrawingKind,
  F13LanguageCode,
} from '../types/cohost';
import { logFunctionCall } from '../utils/logger.ts';
import { normalizeF13Language, validateF13ReferenceImage } from './f13EspressoService.ts';
import { runGeminiGenerateContent } from './geminiClient.ts';

const VALID_KINDS: readonly F13DrawingKind[] = ['drawing', 'diagram', 'chart', 'map'];

/**
 * Pure validator and normalizer for Gemini's curated F13 prompt output.
 * Exported for deterministic unit testing.
 *
 * @param raw - Partial parsed JSON object returned by Gemini.
 * @param fallbackIdea - Original seller prompt/idea to fall back on if empty.
 * @param requestedLanguage - Target F13 language code requested by the user.
 * @returns Sanitized `CuratedF13PromptResult`.
 */
export function normalizeCuratedF13Prompt(
  raw: Partial<CuratedF13PromptResult>,
  fallbackIdea: string,
  requestedLanguage: F13LanguageCode
): CuratedF13PromptResult {
  const kind: F13DrawingKind = VALID_KINDS.includes(raw.kind as F13DrawingKind)
    ? (raw.kind as F13DrawingKind)
    : 'diagram';
  const language = normalizeF13Language(raw.language || requestedLanguage);
  const prompt =
    cleanText(raw.prompt, 1200) ||
    `Clean flat vector technical ${kind} of ${cleanText(fallbackIdea, 200) || 'the product'} with crisp high-contrast outlines and well-spaced callout labels.`;
  const suggestedLabels = Array.isArray(raw.suggestedLabels)
    ? raw.suggestedLabels
        .map((l) => cleanText(l, 48))
        .filter(Boolean)
        .slice(0, 8)
    : [];
  const rationale =
    cleanText(raw.rationale, 220) ||
    'Optimized for crisp leader lines and uncluttered vector part labels in F13 Espresso.';

  return {
    prompt,
    kind,
    labels: raw.labels !== false,
    language,
    photo: Boolean(raw.photo),
    suggestedLabels,
    rationale,
  };
}

/**
 * Curate an optimal F13 Espresso SVG prompt using Gemini (`gemini-4-hydrogen`),
 * optionally grounding on a reference product photo and seller facts.
 *
 * @param params - Product name/idea, facts, desired kind, language, photo flag, and optional image.
 * @returns Validated `CuratedF13PromptResult`.
 */
export async function curateF13PromptWithGemini(params: {
  idea: string;
  productName?: string;
  facts?: string[];
  kind?: F13DrawingKind;
  language?: F13LanguageCode;
  photo?: boolean;
  imageDataUrl?: string;
}): Promise<CuratedF13PromptResult> {
  const idea = cleanText(params.idea, 600);
  const productName = cleanText(params.productName, 100);
  const facts = Array.isArray(params.facts)
    ? params.facts.map((f) => cleanText(f, 180)).filter(Boolean).slice(0, 12)
    : [];
  const language = normalizeF13Language(params.language);
  const requestedKind = params.kind && VALID_KINDS.includes(params.kind) ? params.kind : undefined;

  logFunctionCall('curateF13PromptWithGemini', {
    productName,
    ideaLength: idea.length,
    factCount: facts.length,
    language,
    requestedKind: requestedKind ?? 'auto',
    hasImage: Boolean(params.imageDataUrl),
  });

  const parts: Array<
    { text: string } | { inlineData: { mimeType: string; data: string } }
  > = [];

  if (params.imageDataUrl) {
    const validated = validateF13ReferenceImage(params.imageDataUrl);
    if (validated) {
      const match = validated.match(/^data:([^;]+);base64,(.+)$/);
      if (match) {
        parts.push({ inlineData: { mimeType: match[1], data: match[2] } });
      }
    }
  }

  parts.push({
    text: JSON.stringify({
      task: 'Curate an optimal F13 Espresso vector SVG prompt',
      productName,
      sellerIdea: idea,
      sellerFacts: facts,
      preferredKind: requestedKind ?? 'diagram',
      targetLanguage: language,
      includePhotoCrossfade: Boolean(params.photo),
    }),
  });

  const response = await runGeminiGenerateContent('curate-f13-prompt', {
    model: APP_CONFIG.gemini.model,
    contents: { parts },
    config: {
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      systemInstruction:
        'You are a vector-illustration prompt curator for F13 Espresso (an AI model that outputs clean labelled SVGs for live-shopping OBS overlays). ' +
        'Follow F13 Espresso best practices: ' +
        '1) Pick the best kind: "drawing" (product sketch/cutaway), "diagram" (labelled part breakdown with leader lines), "chart" (data bar/line/pie chart with explicit numbers), or "map" (geographic map). ' +
        '2) Write a clear, concise visual prompt (2-4 sentences) describing the exact angle, clean white/transparent studio composition, distinct separable parts, and 5-7 concise, broadcast-friendly part labels. ' +
        '3) Ensure label names match the targetLanguage and avoid overlapping clutter. ' +
        '4) Return suggestedLabels (5-7 short part names) and a 1-sentence rationale.',
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          prompt: { type: Type.STRING },
          kind: { type: Type.STRING, enum: ['drawing', 'diagram', 'chart', 'map'] },
          labels: { type: Type.BOOLEAN },
          language: { type: Type.STRING },
          photo: { type: Type.BOOLEAN },
          suggestedLabels: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
          rationale: { type: Type.STRING },
        },
        required: ['prompt', 'kind', 'labels', 'language', 'photo', 'suggestedLabels', 'rationale'],
      },
    },
  });

  const parsed = JSON.parse((response.text ?? '{}').trim() || '{}') as Partial<CuratedF13PromptResult>;
  return normalizeCuratedF13Prompt(parsed, idea || productName, language);
}
