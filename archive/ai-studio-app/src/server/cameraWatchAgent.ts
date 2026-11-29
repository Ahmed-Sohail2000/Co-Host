/**
 * Server-Side Gemini Camera Auto Co-Host Watcher Agent
 *
 * Feature Overview:
 * Analyzes a single 768x768 JPEG frame (<= 1 FPS) from the seller's live
 * camera against the product catalog and each product's scene-graph labels.
 * Returns strictly:
 * `{"productId": <catalog id | "none">, "confidence": 0..1,
 *   "partInView": <exact scene-graph label text | null>, "holding": boolean}`.
 *
 * Privacy & Safety:
 * - Never asks Gemini to identify, rate, or describe people.
 * - Never stores camera frames on disk or in logs (inlineData stripped by logger).
 * - Validates `productId` against catalog IDs and `partInView` against exact
 *   scene-graph label strings.
 *
 * Use Cases:
 * - Suggesting or auto-pinning a held-up product after 3 consecutive frames >= 0.75.
 * - Softly spotlighting `partInView` (ring only, no card) after 2 stable frames.
 */

import { ThinkingLevel, Type } from '@google/genai';
import { APP_CONFIG } from '../config/appConfig.ts';
import type { CameraWatchResult } from '../types/cohost';
import { logFunctionCall } from '../utils/logger.ts';
import { runGeminiGenerateContent } from './geminiClient.ts';

export interface CameraWatchInput {
  frameDataUrl: string;
  products: Array<{
    id: string;
    name: string;
    labels: string[];
  }>;
}

/**
 * Parse and validate a base64 JPEG/PNG/WebP camera frame data URL (<= 5 MB).
 *
 * @param dataUrl - Base64 frame data URL.
 * @returns `{ mimeType, data }`.
 */
function parseCameraFrame(dataUrl: string): { mimeType: string; data: string } {
  const match = dataUrl.match(/^data:([^;]+);base64,([A-Za-z0-9+/=]+)$/);
  if (!match) {
    throw new Error('Invalid camera frame format.');
  }
  const mimeType = match[1].toLowerCase();
  const data = match[2];
  if (!APP_CONFIG.security.allowedImageMimeTypes.includes(mimeType)) {
    throw new Error(`Unsupported camera frame MIME type: ${mimeType}`);
  }
  if (Math.floor((data.length * 3) / 4) > APP_CONFIG.security.maxPhotoBytes) {
    throw new Error('Camera frame exceeds 5 MB limit.');
  }
  return { mimeType, data };
}

/**
 * Validate a Gemini camera watch output strictly against catalog IDs and
 * that product's exact scene-graph labels.
 *
 * @param raw - Parsed JSON response from Gemini.
 * @param products - Catalog entries with scene-graph labels.
 * @returns Validated `CameraWatchResult`.
 */
export function validateCameraWatchResult(
  raw: Partial<CameraWatchResult>,
  products: CameraWatchInput['products']
): CameraWatchResult {
  logFunctionCall('validateCameraWatchResult', {
    productId: raw.productId,
    confidence: raw.confidence,
    partInView: raw.partInView,
  });

  const matchedProduct =
    typeof raw.productId === 'string'
      ? products.find((p) => p.id === raw.productId || p.name.toLowerCase() === raw.productId!.toLowerCase())
      : undefined;

  const productId = matchedProduct ? matchedProduct.id : 'none';
  const confidence =
    typeof raw.confidence === 'number' && Number.isFinite(raw.confidence)
      ? Math.max(0, Math.min(1, raw.confidence))
      : 0;

  let partInView: string | null = null;
  if (matchedProduct && typeof raw.partInView === 'string' && raw.partInView.trim()) {
    const exact = matchedProduct.labels.find(
      (lbl) => lbl.toLowerCase() === raw.partInView!.trim().toLowerCase()
    );
    partInView = exact ?? null;
  }

  return {
    productId,
    confidence: productId === 'none' ? 0 : confidence,
    partInView,
    holding: productId !== 'none' && Boolean(raw.holding),
  };
}

/**
 * Run Gemini multimodal vision on one live camera frame to detect which catalog
 * product and scene-graph part are currently in view.
 *
 * @param input - Camera JPEG frame + catalog products with their scene labels.
 * @returns Validated `CameraWatchResult`.
 */
export async function watchCameraFrameWithGemini(
  input: CameraWatchInput
): Promise<CameraWatchResult> {
  logFunctionCall('watchCameraFrameWithGemini', {
    productCount: input.products.length,
    hasFrame: Boolean(input.frameDataUrl),
  });

  const { mimeType, data } = parseCameraFrame(input.frameDataUrl);

  const response = await runGeminiGenerateContent('camera-watch', {
    model: APP_CONFIG.gemini.model,
    contents: {
      parts: [
        { inlineData: { mimeType, data } },
        {
          text:
            `Inspect ONLY the retail product shown in this live-shopping frame (never describe people).\n` +
            `Catalog products and their exact diagram labels: ${JSON.stringify(input.products)}.\n` +
            `Return JSON with:\n` +
            `- productId: one of the exact catalog "id" values above, or "none" if no catalog product is clearly visible.\n` +
            `- confidence: number from 0 to 1.\n` +
            `- partInView: one exact label string from that product's labels array if a specific part is prominently shown or pointed at, otherwise null.\n` +
            `- holding: true if the product is actively being held up or showcased on camera.`,
        },
      ],
    },
    config: {
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          productId: { type: Type.STRING },
          confidence: { type: Type.NUMBER },
          partInView: { type: Type.STRING, nullable: true },
          holding: { type: Type.BOOLEAN },
        },
        required: ['productId', 'confidence', 'partInView', 'holding'],
      },
    },
  });

  const rawText = (response.text ?? '').trim();
  if (!rawText) {
    return { productId: 'none', confidence: 0, partInView: null, holding: false };
  }
  const parsed = JSON.parse(rawText) as Partial<CameraWatchResult>;
  return validateCameraWatchResult(parsed, input.products);
}
