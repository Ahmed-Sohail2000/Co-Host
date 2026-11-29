/**
 * Frontend Client for Server-Side Co-Host Gemini Endpoints
 *
 * Feature Overview:
 * Invokes the Express backend's `/api/gemini/*` endpoints so `@google/genai`
 * and `GEMINI_API_KEY` remain exclusively server-side. Covers all five Gemini
 * workflows in Co-Host:
 * 1. `guardChatMessage`: classifies `{ intent, safe, reason }`.
 * 2. `answerViewerQuestion`: maps question + scene graph + seller facts to
 *    `{ labelText, answer, needsWebCheck }`.
 * 3. `synthesizeWebAnswer`: synthesizes Tavily results into `{ answer, sourceDomain }`.
 * 4. `generateAudioDescriptionTour`: scripts a 30-second top-to-bottom tour.
 * 5. `recognizeProductFrame`: identifies which product is held up on camera.
 *
 * Use Cases:
 * - Powering the LIVE screen's chat pipeline, Audio Description, and Auto Co-Host.
 */

import type {
  AnswerResult,
  AudioDescriptionTour,
  CameraWatchResult,
  ChatEvaluateResult,
  CuratedF13PromptResult,
  ExtractedVideoProduct,
  F13DrawingKind,
  F13LanguageCode,
  GuardResult,
  LabelExplanationResult,
  RecognitionResult,
  SceneForAI,
  SupportedLang,
  TavilySearchResult,
  ToolRouteResult,
  WebAnswerResult,
} from '../types/cohost';
import { logFunctionCall } from '../utils/logger';

/**
 * Shared JSON POST helper for same-origin `/api/gemini/*` routes.
 *
 * @param endpoint - Relative API path.
 * @param body - Serializable JSON payload.
 * @returns Parsed JSON response of type `T`.
 */
async function postGemini<T>(endpoint: string, body: Record<string, unknown>): Promise<T> {
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const json = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new Error(json.error || `Gemini route ${endpoint} failed (HTTP ${res.status})`);
  }
  return json;
}

/**
 * Classify a viewer chat message for safety and intent via `/api/gemini/guard`.
 *
 * @param params - Viewer handle and cleaned chat message.
 * @returns Structured `GuardResult`.
 */
export async function guardChatMessage(params: {
  viewer: string;
  message: string;
}): Promise<GuardResult> {
  logFunctionCall('guardChatMessage', { viewer: params.viewer, messageLength: params.message.length });
  return postGemini<GuardResult>('/api/gemini/guard', params);
}

/**
 * Ask Gemini to map a viewer question to an exact scene-graph label and answer
 * in <= 20 words grounded strictly in seller facts and the scene graph.
 *
 * @param params - Product metadata, question, language, facts, and `SceneForAI`.
 * @returns Validated `AnswerResult`.
 */
export async function answerViewerQuestion(params: {
  productName: string;
  price: string;
  question: string;
  language: SupportedLang;
  facts: string[];
  scene: SceneForAI;
}): Promise<AnswerResult> {
  logFunctionCall('answerViewerQuestion', {
    productName: params.productName,
    language: params.language,
    labelCount: params.scene.labels.length,
    factCount: params.facts.length,
  });
  return postGemini<AnswerResult>('/api/gemini/answer', params);
}

/**
 * Synthesize Tavily web search snippets into a concise, cited answer via
 * `/api/gemini/web-answer`.
 *
 * @param params - Product name, question, language, and Tavily results.
 * @returns Validated `WebAnswerResult` with `sourceDomain` only when supported.
 */
export async function synthesizeWebAnswer(params: {
  productName: string;
  question: string;
  language: SupportedLang;
  results: TavilySearchResult[];
}): Promise<WebAnswerResult> {
  logFunctionCall('synthesizeWebAnswer', {
    productName: params.productName,
    language: params.language,
    resultCount: params.results.length,
  });
  return postGemini<WebAnswerResult>('/api/gemini/web-answer', params);
}

/**
 * Generate a 30-second top-to-bottom Audio Description tour via
 * `/api/gemini/audio-description`.
 *
 * @param params - Product name, price, language, facts, and `SceneForAI`.
 * @returns Validated `AudioDescriptionTour`.
 */
export async function generateAudioDescriptionTour(params: {
  productName: string;
  price: string;
  language: SupportedLang;
  facts: string[];
  scene: SceneForAI;
}): Promise<AudioDescriptionTour> {
  logFunctionCall('generateAudioDescriptionTour', {
    productName: params.productName,
    language: params.language,
    labelCount: params.scene.labels.length,
  });
  return postGemini<AudioDescriptionTour>('/api/gemini/audio-description', params);
}

/**
 * Identify which catalog product is visible in a webcam frame via
 * `/api/gemini/recognize`.
 *
 * @param params - Captured JPEG/PNG frame data URL and catalog product names.
 * @returns Validated `RecognitionResult`.
 */
export async function recognizeProductFrame(params: {
  frameDataUrl: string;
  productNames: string[];
}): Promise<RecognitionResult> {
  logFunctionCall('recognizeProductFrame', {
    productCount: params.productNames.length,
    frameLength: params.frameDataUrl.length,
  });
  return postGemini<RecognitionResult>('/api/gemini/recognize', params);
}

/**
 * Route a viewer question through Gemini Function Calling (`/api/gemini/tool-route`)
 * so Gemini can autonomously call `f13_draw_diagram`, `highlight_product_part`,
 * or `search_product_specs`.
 *
 * @param params - Product info, viewer question, language, facts, and `SceneForAI`.
 * @returns Structured `ToolRouteResult` with tool call arguments.
 */
export async function routeViewerQuestionWithTools(params: {
  productName: string;
  price: string;
  question: string;
  language: SupportedLang;
  facts: string[];
  scene: SceneForAI;
}): Promise<ToolRouteResult> {
  logFunctionCall('routeViewerQuestionWithTools', {
    productName: params.productName,
    language: params.language,
    labelCount: params.scene.labels.length,
  });
  return postGemini<ToolRouteResult>('/api/gemini/tool-route', params);
}

/**
 * Extract a structured live-stream product, Tavily search query, and F13 SVG
 * prompt from a captured live video frame and/or seller speech transcript.
 *
 * @param params - Optional frame data URL, live transcript, and language.
 * @returns Structured `ExtractedVideoProduct`.
 */
export async function extractProductFromVideo(params: {
  frameDataUrl?: string;
  transcript?: string;
  language: SupportedLang;
}): Promise<ExtractedVideoProduct> {
  logFunctionCall('extractProductFromVideo', {
    hasFrame: Boolean(params.frameDataUrl),
    transcriptLength: params.transcript?.length ?? 0,
    language: params.language,
  });
  return postGemini<ExtractedVideoProduct>('/api/gemini/extract-product', params);
}

/**
 * Generate a concise spoken explanation for a selected F13 SVG text label so
 * Gradium TTS can explain it aloud immediately on selection.
 *
 * @param params - Product metadata, clicked SVG label text, facts, optional Tavily results, and language.
 * @returns `LabelExplanationResult`.
 */
export async function explainSvgLabel(params: {
  productName: string;
  price: string;
  labelText: string;
  language: SupportedLang;
  facts: string[];
  webResults?: TavilySearchResult[];
}): Promise<LabelExplanationResult> {
  logFunctionCall('explainSvgLabel', {
    productName: params.productName,
    labelText: params.labelText,
    language: params.language,
  });
  return postGemini<LabelExplanationResult>('/api/gemini/explain-label', params);
}

/**
 * Evaluate an incoming live-shopping chat message in one structured Gemini pass
 * (`/api/gemini/chat-evaluate`).
 *
 * @param params - Viewer, message, language, pinned product facts, catalog, and scene graph.
 * @returns Validated `ChatEvaluateResult`.
 */
export async function evaluateChatMessage(params: {
  viewer: string;
  message: string;
  language: SupportedLang;
  pinnedProduct: { id: string; name: string; price: string; facts: string[] };
  catalog: Array<{ id: string; name: string; price: string }>;
  scene: SceneForAI;
}): Promise<ChatEvaluateResult> {
  logFunctionCall('evaluateChatMessage', {
    viewer: params.viewer,
    language: params.language,
    pinnedProductId: params.pinnedProduct.id,
  });
  return postGemini<ChatEvaluateResult>('/api/gemini/chat-evaluate', params);
}

/**
 * Send one 768x768 JPEG camera frame (<= 1 FPS) to `/api/gemini/camera-watch`
 * to detect held product and partInView without describing people.
 *
 * @param params - Frame data URL and catalog products with scene labels.
 * @returns Validated `CameraWatchResult`.
 */
export async function watchCameraFrame(params: {
  frameDataUrl: string;
  products: Array<{ id: string; name: string; labels: string[] }>;
}): Promise<CameraWatchResult> {
  logFunctionCall('watchCameraFrame', {
    productCount: params.products.length,
    frameLength: params.frameDataUrl.length,
  });
  return postGemini<CameraWatchResult>('/api/gemini/camera-watch', params);
}

/**
 * Ask Google's frontier Gemini model to curate a crisp, label-rich F13 Espresso
 * SVG prompt from a seller idea, product facts, or optional reference image.
 *
 * @param params - Idea/product metadata, optional kind/language/photo/imageDataUrl.
 * @returns Validated `CuratedF13PromptResult`.
 */
export async function curateF13PromptClient(params: {
  idea: string;
  productName?: string;
  facts?: string[];
  kind?: F13DrawingKind;
  language?: F13LanguageCode;
  photo?: boolean;
  imageDataUrl?: string;
}): Promise<CuratedF13PromptResult> {
  logFunctionCall('curateF13PromptClient', {
    productName: params.productName ?? '',
    language: params.language ?? 'en',
    kind: params.kind ?? 'auto',
    photo: Boolean(params.photo),
    hasImage: Boolean(params.imageDataUrl),
  });
  return postGemini<CuratedF13PromptResult>('/api/gemini/curate-f13-prompt', params);
}
