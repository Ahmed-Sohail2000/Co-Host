/**
 * Co-Host Voice Output Service (Gradium via Local Server + Browser Fallback)
 *
 * Feature Overview:
 * Speaks Co-Host answers and 30-second Audio Description sentences using the
 * local server's Gradium endpoint (`POST /api/tts`), and automatically falls
 * back to the browser's `window.speechSynthesis` when Gradium is unavailable or
 * returns a non-audio response. Returns a Promise that resolves ONLY when audio
 * playback completes (or is cancelled), enabling sequential Audio Description
 * tours that wait for each sentence to finish before advancing.
 *
 * Use Cases:
 * - Speaking viewer Q&A answers in the viewer's chosen language (`en/de/tr/ar/fr/es`).
 * - Driving synchronized part-by-part Audio Description tours for blind viewers.
 * - Immediately interrupting speech when the host stops a tour or triggers a new answer.
 */

import { APP_CONFIG } from '../config/appConfig';
import type { SupportedLang } from '../types/cohost';
import { logFunctionCall } from '../utils/logger';
import { cleanText } from './chatSecurity';
import { fetchGradiumAudio } from './localServerClient';
import { fetchServerGradiumAudio } from './partnerApiClient';

let activeAudioEl: HTMLAudioElement | null = null;
let activeObjectUrl: string | null = null;
let activeCancelResolver: (() => void) | null = null;

/**
 * Stop any currently playing Gradium audio clip or browser speech synthesis
 * utterance and resolve any awaiting playback promise.
 */
export function stopSpeaking(): void {
  logFunctionCall('stopSpeaking');
  if (activeAudioEl) {
    activeAudioEl.pause();
    activeAudioEl.currentTime = 0;
    activeAudioEl = null;
  }
  if (activeObjectUrl) {
    URL.revokeObjectURL(activeObjectUrl);
    activeObjectUrl = null;
  }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // Ignore synthesis cancel errors in restricted environments.
    }
  }
  if (activeCancelResolver) {
    const resolve = activeCancelResolver;
    activeCancelResolver = null;
    resolve();
  }
}

/**
 * Resolve BCP-47 locale tag for a supported Co-Host language code.
 *
 * @param lang - Short language code (`en`, `de`, `tr`, `ar`, `fr`, `es`).
 * @returns BCP-47 locale string (e.g. `tr-TR`).
 */
function toBcp47(lang: SupportedLang): string {
  const entry = APP_CONFIG.languages.find((l) => l.code === lang);
  return entry?.bcp47 ?? 'en-US';
}

/**
 * Speak text using Gradium (server-side `/api/partners/tts` first, then local
 * server `/api/tts`) with automatic fallback to `window.speechSynthesis`.
 * Resolves when playback finishes so multi-step Audio Description tours pace cleanly.
 *
 * @param baseUrl - Normalized local server base URL.
 * @param text - Text to speak (sanitized and capped at 500 chars).
 * @param lang - Language code for voice selection.
 * @returns Which voice engine spoke (`'gradium'` or `'browser'`).
 */
export async function speakAndWait(
  baseUrl: string,
  text: string,
  lang: SupportedLang = 'en'
): Promise<'gradium' | 'browser'> {
  const safeText = cleanText(text, 500);
  logFunctionCall('speakAndWait', { textLength: safeText.length, lang });
  if (!safeText) {
    return 'browser';
  }

  stopSpeaking();

  // 1. Try Gradium via our Express server first, then local server fallback.
  const audioBlob =
    (await fetchServerGradiumAudio(safeText, lang)) ??
    (await fetchGradiumAudio(baseUrl, safeText, lang));
  if (audioBlob) {
    return await new Promise<'gradium'>((resolve) => {
      const url = URL.createObjectURL(audioBlob);
      const audio = new Audio(url);
      activeAudioEl = audio;
      activeObjectUrl = url;

      const finish = () => {
        if (activeAudioEl === audio) {
          activeAudioEl = null;
        }
        if (activeObjectUrl === url) {
          URL.revokeObjectURL(url);
          activeObjectUrl = null;
        }
        activeCancelResolver = null;
        resolve('gradium');
      };

      activeCancelResolver = finish;
      audio.onended = finish;
      audio.onerror = finish;
      audio.play().catch(finish);
    });
  }

  // 2. Fallback to browser SpeechSynthesis and await onend (with safety timeout).
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    return 'browser';
  }

  return await new Promise<'browser'>((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) {
        return;
      }
      settled = true;
      window.clearTimeout(fallbackTimer);
      activeCancelResolver = null;
      resolve('browser');
    };

    // Estimate max duration so headless browsers without TTS audio drivers never stall.
    const estimatedMs = Math.max(1500, Math.min(10_000, safeText.length * 85));
    const fallbackTimer = window.setTimeout(finish, estimatedMs);
    activeCancelResolver = finish;

    try {
      const utterance = new SpeechSynthesisUtterance(safeText);
      utterance.lang = toBcp47(lang);
      utterance.rate = 1.0;
      utterance.onend = finish;
      utterance.onerror = finish;
      window.speechSynthesis.speak(utterance);
    } catch {
      finish();
    }
  });
}
