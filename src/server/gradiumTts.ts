/**
 * Server-Side Gradium Text-to-Speech Integration Module for Co-Host
 *
 * Feature Overview:
 * Implements real server-side voice synthesis using Gradium's official REST
 * Text-to-Speech API (`POST https://api.gradium.ai/api/speech/tts`) with the
 * `x-api-key` header read strictly from `process.env.GRADIUM_API_KEY`.
 * - Never sends `GRADIUM_API_KEY` to the browser or prints it to logs.
 * - Supports optional `GRADIUM_TTS_URL` (e.g. `https://eu.api.gradium.ai/api/speech/tts`
 *   for EU residency) and `GRADIUM_VOICE_ID` overrides via server environment.
 * - Requests `output_format: "wav"` and `only_audio: true` to stream binary WAV
 *   bytes directly back to the host panel.
 * - Falls back cleanly (`{ ok: false }`) if the key is unset or the API fails,
 *   allowing the browser to fall back seamlessly to `window.speechSynthesis`.
 *
 * Use Cases:
 * - Speaking live-shopping Q&A answers in the Co-Host voice.
 * - Narrating 30-second top-to-bottom Audio Description tours for blind viewers.
 * - Verifying live Gradium connectivity in Settings with a harmless cached probe.
 */

import { APP_CONFIG } from '../config/appConfig.ts';
import type { PartnerHealthItem, SupportedLang } from '../types/cohost';
import { logFunctionCall } from '../utils/logger.ts';

export interface GradiumTtsResult {
  ok: boolean;
  configured: boolean;
  audioBuffer?: Buffer;
  contentType?: string;
  reason?: string;
}

let cachedHealth: { item: PartnerHealthItem; checkedAt: number } | null = null;

/**
 * Resolve the configured Gradium REST TTS endpoint, validating that only HTTPS
 * URLs are allowed.
 *
 * @returns Validated Gradium TTS endpoint URL.
 */
function resolveGradiumEndpoint(): string {
  const override = process.env.GRADIUM_TTS_URL?.trim();
  if (override) {
    try {
      const parsed = new URL(override);
      if (parsed.protocol === 'https:') {
        return parsed.toString();
      }
    } catch {
      // Fall back to default official endpoint if override is malformed.
    }
  }
  return APP_CONFIG.gradium.ttsEndpoint;
}

/**
 * Determine whether `GRADIUM_API_KEY` is present in the server environment.
 *
 * @returns True if a non-empty Gradium API key is configured.
 */
export function isGradiumKeySet(): boolean {
  const key = process.env.GRADIUM_API_KEY?.trim() ?? '';
  return key.length > 0;
}

/**
 * Synthesize spoken WAV audio using Gradium's official REST TTS endpoint
 * (`POST https://api.gradium.ai/api/speech/tts`) with `x-api-key` auth.
 *
 * @param text - Clean sentence text to synthesize (capped at 500 characters).
 * @param lang - Viewer or overlay language code (`en`, `de`, `tr`, `ar`, `fr`, `es`).
 * @returns Structured `GradiumTtsResult` containing binary audio bytes on success.
 */
export async function gradiumTTS(
  text: string,
  lang: SupportedLang = 'en'
): Promise<GradiumTtsResult> {
  const clean = text.trim().slice(0, 500);
  logFunctionCall('gradiumTTS', { textLength: clean.length, lang });

  const apiKey = process.env.GRADIUM_API_KEY?.trim() ?? '';
  if (!apiKey) {
    return {
      ok: false,
      configured: false,
      reason: 'GRADIUM_API_KEY is not set in server secrets; using browser voice fallback.',
    };
  }
  if (!clean) {
    return {
      ok: false,
      configured: true,
      reason: 'Empty text provided.',
    };
  }

  const endpoint = resolveGradiumEndpoint();
  const voiceId = process.env.GRADIUM_VOICE_ID?.trim() || APP_CONFIG.gradium.defaultVoiceId;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), APP_CONFIG.gradium.timeoutMs);

  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'x-api-key': apiKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        text: clean,
        voice_id: voiceId,
        model_name: APP_CONFIG.gradium.modelName,
        output_format: APP_CONFIG.gradium.outputFormat,
        only_audio: true,
      }),
      signal: controller.signal,
    });

    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      return {
        ok: false,
        configured: true,
        reason: `Gradium HTTP ${response.status}${errText ? `: ${errText.slice(0, 120)}` : ''}`,
      };
    }

    const contentType = response.headers.get('content-type') || 'audio/wav';
    const arrayBuffer = await response.arrayBuffer();
    const audioBuffer = Buffer.from(arrayBuffer);

    if (audioBuffer.byteLength < 44) {
      return {
        ok: false,
        configured: true,
        reason: 'Gradium returned an empty audio buffer; falling back to browser voice.',
      };
    }

    return {
      ok: true,
      configured: true,
      audioBuffer,
      contentType,
    };
  } catch (err) {
    return {
      ok: false,
      configured: true,
      reason: err instanceof Error ? err.message : 'Gradium request failed',
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Run a harmless, cached live synthesis probe ("Hi") against Gradium REST TTS
 * for the Settings Partner Status Row. Never returns or logs the secret key.
 *
 * @returns `PartnerHealthItem` describing whether Gradium is live or on browser voice fallback.
 */
export async function checkGradiumHealth(): Promise<PartnerHealthItem> {
  logFunctionCall('checkGradiumHealth');
  if (!isGradiumKeySet()) {
    return {
      ok: false,
      mode: 'browser voice',
      detail: 'GRADIUM_API_KEY not set in AI Studio secrets (using browser voice).',
    };
  }

  if (cachedHealth && Date.now() - cachedHealth.checkedAt < APP_CONFIG.gradium.healthCacheTtlMs) {
    return cachedHealth.item;
  }

  const probe = await gradiumTTS('Hi', 'en');
  const item: PartnerHealthItem = probe.ok
    ? {
        ok: true,
        mode: 'Gradium TTS',
        detail: `Connected (${probe.audioBuffer?.byteLength ?? 0} B WAV test clip).`,
      }
    : {
        ok: false,
        mode: 'browser voice',
        detail: `${probe.reason || 'Gradium probe failed'} (using browser voice).`,
      };

  cachedHealth = { item, checkedAt: Date.now() };
  return item;
}
