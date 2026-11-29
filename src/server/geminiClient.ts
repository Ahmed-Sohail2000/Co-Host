/**
 * Server-Side Gemini Client Wrapper for Co-Host
 *
 * Feature Overview:
 * Manages initialization and execution of the official `@google/genai` SDK on
 * the Express server so `GEMINI_API_KEY` stays strictly server-side. Sets the
 * required `User-Agent: aistudio-build` header and logs every GenAI invocation
 * at info level (model, prompt, config, output, and duration) with any base64
 * `inlineData` stripped cleanly.
 *
 * Use Cases:
 * - Chat safety and intent classification (`GUARD`).
 * - Scene-graph-grounded Q&A (`ANSWER`) and Tavily web synthesis.
 * - Top-to-bottom accessible `AUDIO DESCRIPTION` script generation.
 * - Webcam frame product recognition (`AUTO CO-HOST`).
 */

import {
  GoogleGenAI,
  type GenerateContentParameters,
  type GenerateContentResponse,
} from '@google/genai';
import { APP_CONFIG } from '../config/appConfig.ts';
import { logFunctionCall, logGenAiCall } from '../utils/logger.ts';

let sharedClient: GoogleGenAI | null = null;

/**
 * Retrieve or lazily construct the shared server-side `GoogleGenAI` client.
 *
 * @returns Initialized `GoogleGenAI` SDK instance.
 */
export function getGeminiClient(): GoogleGenAI {
  logFunctionCall('getGeminiClient');
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error(
      'GEMINI_API_KEY is not configured on the server. Add it in Settings > Secrets.'
    );
  }
  if (!sharedClient) {
    sharedClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': APP_CONFIG.gemini.userAgent,
        },
      },
    });
  }
  return sharedClient;
}

/**
 * Invoke `ai.models.generateContent` with unified info logging (stripping
 * inlineData blobs) and clean error propagation.
 *
 * @param operation - Descriptive operation label for logs.
 * @param params - Standard `@google/genai` `GenerateContentParameters`.
 * @returns Raw `GenerateContentResponse`.
 */
export async function runGeminiGenerateContent(
  operation: string,
  params: GenerateContentParameters
): Promise<GenerateContentResponse> {
  const startedAt = Date.now();
  const ai = getGeminiClient();

  try {
    const response = await ai.models.generateContent(params);
    logGenAiCall({
      operation,
      model: params.model,
      prompt: params.contents,
      config: params.config,
      output: response.text ?? '',
      durationMs: Date.now() - startedAt,
    });
    return response;
  } catch (error) {
    logGenAiCall({
      operation,
      model: params.model,
      prompt: params.contents,
      config: params.config,
      error,
      durationMs: Date.now() - startedAt,
    });
    throw error;
  }
}
