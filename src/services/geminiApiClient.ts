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
  GuardResult,
  RecognitionResult,
  SceneForAI,
  SupportedLang,
  TavilySearchResult,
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
