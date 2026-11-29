/**
 * "Say It, See It" Voice-to-Drawing Speech Recognition (`src/services/sayItSeeIt.ts`)
 *
 * Feature Overview:
 * Wraps the browser Web Speech API (`SpeechRecognition` / `webkitSpeechRecognition`)
 * so a host can hold `V` (or press-and-hold the "Say it, see it" button in the Voice
 * tab), describe a new product feature or spec out loud, watch the live transcript
 * update in real time, and automatically trigger Gemini Prompt Curation + F13 drawing
 * on release.
 *
 * Live Show Use Cases:
 * - Turning spoken seller explanations mid-stream into a fresh labelled F13 SVG
 *   diagram without typing.
 *
 * Inputs / Outputs:
 * - `isSpeechRecognitionSupported()`: checks browser API availability.
 * - `SayItSeeItController`: start(lang, callbacks) / stop() lifecycle controller.
 *
 * Partners Used:
 * - Gemini (curates spoken transcript into an F13 prompt).
 * - F13 Espresso (renders the spoken spec as a labelled SVG + aligned photo).
 */

import { APP_CONFIG } from '../config';
import { logFunctionCall } from '../logger';
import type { SupportedLang } from '../types/cohost';

interface BrowserSpeechRecognition extends EventTarget {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onresult: ((ev: {
    results: ArrayLike<{
      isFinal: boolean;
      0?: { transcript?: string };
    }>;
  }) => void) | null;
  onerror: ((ev: { error?: string }) => void) | null;
  onend: (() => void) | null;
}

type SpeechRecognitionCtor = new () => BrowserSpeechRecognition;

/**
 * Resolve the browser's `SpeechRecognition` constructor if present.
 *
 * @returns Constructor or `null` when unsupported.
 */
function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return win.SpeechRecognition || win.webkitSpeechRecognition || null;
}

/**
 * Check whether browser speech-to-text is available for "Say it, see it".
 *
 * @returns True if Web Speech Recognition API is supported.
 */
export function isSpeechRecognitionSupported(): boolean {
  return Boolean(getSpeechRecognitionCtor());
}

/**
 * Controller managing one live "Say it, see it" listening session.
 */
export class SayItSeeItController {
  private recognition: BrowserSpeechRecognition | null = null;
  private latestTranscript = '';
  private active = false;

  /**
   * Begin listening for spoken product specs in the chosen stream language.
   *
   * @param lang - Active stream language code.
   * @param callbacks - Transcript, final commit, and error callbacks.
   * @returns True if listening started; false if unsupported.
   */
  public start(
    lang: SupportedLang,
    callbacks: {
      onTranscript: (text: string) => void;
      onFinish: (finalText: string) => void;
      onError: (message: string) => void;
    }
  ): boolean {
    if (this.active) return true;
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      callbacks.onError('Browser speech recognition unavailable — type your description below instead.');
      return false;
    }

    const langEntry = APP_CONFIG.languages.find((l) => l.code === lang);
    const bcp47 = langEntry?.bcp47 ?? 'en-US';
    logFunctionCall('SayItSeeItController.start', { lang, bcp47 });

    const rec = new Ctor();
    rec.lang = bcp47;
    rec.interimResults = true;
    rec.continuous = true;
    rec.maxAlternatives = 1;

    this.latestTranscript = '';
    this.active = true;
    this.recognition = rec;

    rec.onresult = (event) => {
      const chunks: string[] = [];
      for (let i = 0; i < event.results.length; i += 1) {
        const piece = event.results[i]?.[0]?.transcript?.trim();
        if (piece) chunks.push(piece);
      }
      const joined = chunks.join(' ').trim();
      this.latestTranscript = joined;
      callbacks.onTranscript(joined);
    };

    rec.onerror = (ev) => {
      this.active = false;
      this.recognition = null;
      const code = ev.error || 'unknown';
      if (code === 'not-allowed') {
        callbacks.onError('Microphone permission denied — allow mic access in your browser.');
      } else if (code !== 'no-speech' && code !== 'aborted') {
        callbacks.onError(`Voice capture error (${code}).`);
      }
    };

    rec.onend = () => {
      const captured = this.latestTranscript.trim();
      this.active = false;
      this.recognition = null;
      callbacks.onFinish(captured);
    };

    try {
      rec.start();
      return true;
    } catch (err) {
      this.active = false;
      this.recognition = null;
      callbacks.onError(err instanceof Error ? err.message : 'Could not start microphone.');
      return false;
    }
  }

  /**
   * Stop listening and finalize the captured transcript.
   */
  public stop(): void {
    if (!this.recognition) return;
    logFunctionCall('SayItSeeItController.stop');
    try {
      this.recognition.stop();
    } catch {
      this.active = false;
      this.recognition = null;
    }
  }
}
