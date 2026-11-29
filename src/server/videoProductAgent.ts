/**
 * Server-Side Gemini Video-to-Product & SVG Label Voice Explanation Agent
 *
 * Feature Overview:
 * Powers Co-Host's video-first live-shopping workflow using `gemini-4-hydrogen`:
 * 1. `extractProductFromVideoAndTranscript`: Analyzes a captured live video
 *    frame (optional) and/or the seller's spoken voice transcript to create a
 *    structured catalog product (`name`, `price`, `searchQuery` for Tavily web
 *    scraping, concise `facts`, and an `svgPrompt` for F13 Espresso).
 * 2. `explainSvgLabelWithContext`: Generates a crisp, spoken-ready explanation
 *    (<= 24 words) for any SVG text label selected by the seller or viewer,
 *    grounded strictly in seller and Tavily-scraped facts so **Gradium TTS**
 *    can speak it aloud immediately.
 * 3. `normalizeExtractedProduct`: Deterministic pure sanitizer exported for
 *    unit tests so malformed model output never breaks product creation.
 *
 * Use Cases:
 * - Video-only live selling (no chat required): hold up an item on OBS/webcam,
 *   speak a brief pitch, auto-scrape specs via Tavily, and render an F13 SVG.
 * - Clicking any label on the live F13 SVG overlay to hear Gradium explain it.
 */

import { ThinkingLevel, Type } from '@google/genai';
import { APP_CONFIG } from '../config/appConfig.ts';
import { cleanText } from '../services/chatSecurity.ts';
import type {
  ExtractedVideoProduct,
  LabelExplanationResult,
  SupportedLang,
  TavilySearchResult,
} from '../types/cohost';
import { logFunctionCall } from '../utils/logger.ts';
import { runGeminiGenerateContent } from './geminiClient.ts';

/**
 * Deterministically clean and normalize Gemini's extracted video product output.
 *
 * @param raw - Untrusted partial object parsed from Gemini JSON output.
 * @param fallbackTranscript - Seller's live spoken transcript for safe fallback.
 * @returns Sanitized `ExtractedVideoProduct`.
 */
export function normalizeExtractedProduct(
  raw: Partial<ExtractedVideoProduct> | null | undefined,
  fallbackTranscript = ''
): ExtractedVideoProduct {
  logFunctionCall('normalizeExtractedProduct', {
    hasName: Boolean(raw?.name),
    factCount: Array.isArray(raw?.facts) ? raw.facts.length : 0,
  });

  const name = cleanText(raw?.name, 72) || cleanText(fallbackTranscript, 48) || 'Featured product';
  const price = cleanText(raw?.price, 24) || '€99';
  const category = cleanText(raw?.category, 40) || 'Product';
  const searchQuery =
    cleanText(raw?.searchQuery, 160) || `${name} key specifications materials features`;
  const svgPrompt =
    cleanText(raw?.svgPrompt, 240) ||
    `Clean technical labelled product diagram of ${name} showing main exterior and functional parts`;
  const facts = Array.isArray(raw?.facts)
    ? raw.facts
        .map((f) => cleanText(f, 160))
        .filter(Boolean)
        .slice(0, 6)
    : [];

  return {
    name,
    price,
    category,
    searchQuery,
    svgPrompt,
    facts:
      facts.length > 0
        ? facts
        : [`${name} presented live on stream`, `Listed price: ${price}`],
  };
}

/**
 * Parse and validate an optional base64 video frame data URL (PNG/JPEG/WebP, <= 5 MB).
 *
 * @param dataUrl - Data URL string captured from live `<video>` canvas.
 * @returns Validated `{ mimeType, data }` or `null` if omitted.
 */
function parseOptionalFrame(dataUrl?: string): { mimeType: string; data: string } | null {
  if (!dataUrl || typeof dataUrl !== 'string') {
    return null;
  }
  const match = dataUrl.match(/^data:([^;]+);base64,([A-Za-z0-9+/=]+)$/);
  if (!match) {
    throw new Error('Invalid video frame data URL.');
  }
  const mimeType = match[1].toLowerCase();
  const data = match[2];
  if (!APP_CONFIG.security.allowedImageMimeTypes.includes(mimeType)) {
    throw new Error(`Unsupported video frame MIME type "${mimeType}".`);
  }
  const estimatedBytes = Math.floor((data.length * 3) / 4);
  if (estimatedBytes > APP_CONFIG.security.maxPhotoBytes) {
    throw new Error('Captured video frame exceeds the 5 MB safety limit.');
  }
  return { mimeType, data };
}

/**
 * Identify and structure a live-stream product from a webcam/OBS video frame
 * and/or live seller speech transcript.
 *
 * @param params - Optional frame data URL, optional transcript, and language.
 * @returns Validated `ExtractedVideoProduct` ready for Tavily scraping & F13 drawing.
 */
export async function extractProductFromVideoAndTranscript(params: {
  frameDataUrl?: string;
  transcript?: string;
  language: SupportedLang;
}): Promise<ExtractedVideoProduct> {
  const transcript = cleanText(params.transcript, 500);
  const frame = parseOptionalFrame(params.frameDataUrl);

  logFunctionCall('extractProductFromVideoAndTranscript', {
    hasFrame: Boolean(frame),
    transcriptLength: transcript.length,
    language: params.language,
  });

  if (!frame && !transcript) {
    throw new Error('Provide a live video frame or voice transcript to detect the product.');
  }

  const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];
  if (frame) {
    parts.push({ inlineData: frame });
  }
  parts.push({
    text:
      `Seller live transcript: ${transcript || '(none — inspect the video frame directly)'}\n` +
      `Target language: ${params.language}\n` +
      'Identify the physical product being shown or described on this live shopping stream. ' +
      'Return structured JSON with: concise product name, price (from transcript or reasonable label like "€99" if omitted), ' +
      'short category, a focused Tavily web search query to scrape official product specs, ' +
      'a concise visual prompt for F13 Espresso to draw a labelled vector diagram of the product, ' +
      'and 3-5 factual bullet points mentioned by the seller or clearly visible.',
  });

  const response = await runGeminiGenerateContent('extract-video-product', {
    model: APP_CONFIG.gemini.model,
    contents: { parts },
    config: {
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          name: { type: Type.STRING },
          price: { type: Type.STRING },
          category: { type: Type.STRING },
          searchQuery: { type: Type.STRING },
          svgPrompt: { type: Type.STRING },
          facts: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
        },
        required: ['name', 'price', 'category', 'searchQuery', 'svgPrompt', 'facts'],
      },
    },
  });

  const parsed = JSON.parse((response.text ?? '{}').trim()) as Partial<ExtractedVideoProduct>;
  return normalizeExtractedProduct(parsed, transcript);
}

/**
 * Generate a concise, natural spoken explanation for a selected SVG text label,
 * grounded in seller facts and optional Tavily-scraped web snippets, ready for
 * Gradium TTS playback.
 *
 * @param params - Product metadata, clicked SVG label text, facts, optional Tavily results, and language.
 * @returns `LabelExplanationResult` containing the spoken sentence and optional verified domain.
 */
export async function explainSvgLabelWithContext(params: {
  productName: string;
  price: string;
  labelText: string;
  language: SupportedLang;
  facts: string[];
  webResults?: TavilySearchResult[];
}): Promise<LabelExplanationResult> {
  const productName = cleanText(params.productName, 80);
  const price = cleanText(params.price, 24);
  const labelText = cleanText(params.labelText, 120);
  const facts = params.facts.map((f) => cleanText(f, 200)).filter(Boolean).slice(0, 12);
  const webResults = (params.webResults ?? []).slice(0, 4).map((r) => ({
    title: cleanText(r.title, 120),
    url: cleanText(r.url, 260),
    content: cleanText(r.content, 400),
  }));

  logFunctionCall('explainSvgLabelWithContext', {
    productName,
    labelText,
    language: params.language,
    factCount: facts.length,
    webResultCount: webResults.length,
  });

  const response = await runGeminiGenerateContent('explain-svg-label', {
    model: APP_CONFIG.gemini.model,
    contents: JSON.stringify({
      product: { name: productName, price },
      selectedSvgLabel: labelText,
      language: params.language,
      sellerFacts: facts,
      tavilyWebSnippets: webResults,
    }),
    config: {
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      systemInstruction:
        'You are the live AI voice co-host speaking aloud via Gradium TTS when a seller or viewer taps a label on the F13 SVG diagram. ' +
        'Write ONE vivid, helpful spoken explanation (<= 24 words) in the requested language focused specifically on selectedSvgLabel. ' +
        'Use ONLY sellerFacts and tavilyWebSnippets; never invent numbers or prices. ' +
        'If a tavilyWebSnippet directly supports your explanation, set sourceDomain to its bare hostname (e.g. "sony.com"), else null.',
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          spokenText: { type: Type.STRING },
          sourceDomain: { type: Type.STRING, nullable: true },
        },
        required: ['spokenText', 'sourceDomain'],
      },
    },
  });

  const parsed = JSON.parse((response.text ?? '{}').trim()) as {
    spokenText?: string;
    sourceDomain?: string | null;
  };

  let verifiedDomain: string | null = null;
  if (parsed.sourceDomain && webResults.length > 0) {
    const candidate = cleanText(parsed.sourceDomain, 100)
      .toLowerCase()
      .replace(/^www\./, '');
    const allowedHosts = webResults
      .map((r) => {
        try {
          return new URL(r.url).hostname.toLowerCase().replace(/^www\./, '');
        } catch {
          return '';
        }
      })
      .filter(Boolean);
    if (allowedHosts.some((h) => h === candidate || h.endsWith(`.${candidate}`))) {
      verifiedDomain = candidate;
    }
  }

  return {
    labelText,
    spokenText:
      cleanText(parsed.spokenText, 240) ||
      `${labelText} on the ${productName} (${price}).`,
    sourceDomain: verifiedDomain,
  };
}
