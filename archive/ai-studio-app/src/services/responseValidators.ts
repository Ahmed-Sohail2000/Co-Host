/**
 * Grounded Output Validators and Auto Co-Host Streak Tracker
 *
 * Feature Overview:
 * Enforces Co-Host's core truthfulness and reliability invariants in code rather
 * than trusting raw LLM output:
 * - `validateAnswerAgainstScene`: guarantees `labelText` matches an exact label
 *   present in the SVG scene graph (canonicalizing casing), or forces it to `null`.
 * - `validateWebAnswerSource`: guarantees `sourceDomain` corresponds to a real
 *   hostname present in the Tavily search results, so the "verified" badge is
 *   never hallucinated.
 * - `validateAudioDescriptionTour`: drops any tour step whose `labelText` does
 *   not exist in the scene graph and orders steps top-to-bottom by `anchor.y`.
 * - `validateRecognitionResult`: constrains recognized `productName` to the
 *   active product catalog and clamps `confidence` to `[0, 1]`.
 * - `AutoCohostStreakTracker`: requires two consecutive camera readings above
 *   0.75 confidence for the same product before switching the live overlay.
 *
 * Use Cases:
 * - Shared between server-side Gemini routes and client-side orchestration.
 * - Directly unit-tested via `node:test`.
 */

import { APP_CONFIG } from '../config/appConfig.ts';
import { logFunctionCall } from '../utils/logger.ts';
import type {
  AnswerResult,
  AudioDescriptionTour,
  RecognitionResult,
  SceneForAI,
  TavilySearchResult,
  WebAnswerResult,
} from '../types/cohost';

/**
 * Truncate an answer string safely to at most `maxWords` words while preserving
 * natural punctuation.
 *
 * @param text - Candidate answer sentence.
 * @param maxWords - Maximum word budget (default 20).
 * @returns Word-bounded answer string.
 */
export function enforceWordLimit(
  text: string,
  maxWords: number = APP_CONFIG.security.answerMaxWords
): string {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length <= maxWords) {
    return words.join(' ');
  }
  return `${words.slice(0, maxWords).join(' ').replace(/[,;:\-]+$/, '')}.`;
}

/**
 * Validate a Gemini ANSWER response against the current SVG scene graph.
 * Any `labelText` that does not match an actual non-title scene label is
 * rejected and forced to `null`.
 *
 * @param raw - Raw structured JSON output from Gemini.
 * @param scene - Compact `SceneForAI` label list.
 * @returns Validated `AnswerResult`.
 */
export function validateAnswerAgainstScene(
  raw: Partial<AnswerResult>,
  scene: SceneForAI
): AnswerResult {
  logFunctionCall('validateAnswerAgainstScene', {
    candidateLabel: raw.labelText ?? null,
    sceneLabelCount: scene.labels.length,
  });

  const validParts = scene.labels.filter((l) => !l.isTitle);
  const candidate = typeof raw.labelText === 'string' ? raw.labelText.trim() : '';

  const matched = candidate
    ? validParts.find((l) => l.text.toLowerCase() === candidate.toLowerCase())
    : undefined;

  const cleanAnswer =
    typeof raw.answer === 'string' && raw.answer.trim().length > 0
      ? enforceWordLimit(raw.answer.trim(), APP_CONFIG.security.answerMaxWords)
      : "Good question! I'll ask the seller to answer that one live.";

  return {
    labelText: matched ? matched.text : null,
    answer: cleanAnswer,
    needsWebCheck: Boolean(raw.needsWebCheck),
  };
}

/**
 * Extract normalized hostnames (without leading `www.`) from Tavily results.
 *
 * @param results - Array of Tavily search results.
 * @returns Array of normalized domain strings.
 */
export function extractAllowedDomains(results: TavilySearchResult[]): string[] {
  const domains: string[] = [];
  for (const item of results) {
    if (!item?.url) {
      continue;
    }
    try {
      const host = new URL(item.url).hostname.toLowerCase().replace(/^www\./, '');
      if (host && !domains.includes(host)) {
        domains.push(host);
      }
    } catch {
      // Ignore malformed URLs.
    }
  }
  return domains;
}

/**
 * Validate Gemini's Tavily-grounded web answer, ensuring `sourceDomain` is set
 * ONLY when it matches a real hostname returned by Tavily.
 *
 * @param raw - Raw structured JSON output from Gemini web-answer synthesis.
 * @param results - Actual Tavily results passed to Gemini.
 * @returns Validated `WebAnswerResult`.
 */
export function validateWebAnswerSource(
  raw: Partial<WebAnswerResult>,
  results: TavilySearchResult[]
): WebAnswerResult {
  logFunctionCall('validateWebAnswerSource', {
    candidateDomain: raw.sourceDomain ?? null,
    resultCount: results.length,
  });

  const allowedDomains = extractAllowedDomains(results);
  const candidate = typeof raw.sourceDomain === 'string'
    ? raw.sourceDomain.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0]
    : '';

  const matchedDomain = candidate
    ? allowedDomains.find((d) => d === candidate || d.endsWith(`.${candidate}`) || candidate.endsWith(`.${d}`))
    : undefined;

  const cleanAnswer =
    typeof raw.answer === 'string' && raw.answer.trim().length > 0
      ? enforceWordLimit(raw.answer.trim(), APP_CONFIG.security.answerMaxWords)
      : "I couldn't verify that online—the seller will answer live.";

  return {
    answer: cleanAnswer,
    sourceDomain: matchedDomain ?? null,
  };
}

/**
 * Validate a Gemini Audio Description tour so every step references a real
 * scene label and steps are strictly ordered top-to-bottom by `anchor.y`.
 *
 * @param raw - Raw structured JSON tour from Gemini.
 * @param scene - Compact `SceneForAI` label list.
 * @param productName - Active product name for fallback intro.
 * @returns Grounded, top-to-bottom ordered `AudioDescriptionTour`.
 */
export function validateAudioDescriptionTour(
  raw: Partial<AudioDescriptionTour>,
  scene: SceneForAI,
  productName: string
): AudioDescriptionTour {
  logFunctionCall('validateAudioDescriptionTour', {
    rawSteps: raw.steps?.length ?? 0,
    sceneLabels: scene.labels.length,
  });

  const validParts = scene.labels
    .filter((l) => !l.isTitle)
    .sort((a, b) => a.anchor.y - b.anchor.y || a.anchor.x - b.anchor.x);

  const stepByLower = new Map<string, string>();
  if (Array.isArray(raw.steps)) {
    for (const step of raw.steps) {
      if (typeof step?.labelText === 'string' && typeof step?.sentence === 'string') {
        const key = step.labelText.trim().toLowerCase();
        const sentence = step.sentence.trim();
        if (key && sentence) {
          stepByLower.set(key, sentence);
        }
      }
    }
  }

  const orderedSteps = validParts
    .filter((part) => stepByLower.has(part.text.toLowerCase()))
    .map((part) => ({
      labelText: part.text,
      sentence: stepByLower.get(part.text.toLowerCase())!,
    }));

  return {
    intro:
      typeof raw.intro === 'string' && raw.intro.trim()
        ? raw.intro.trim()
        : `Here is a top-to-bottom audio tour of the ${productName}.`,
    steps: orderedSteps,
  };
}

/**
 * Validate a Gemini Auto Co-Host camera recognition response against the active
 * product catalog names.
 *
 * @param raw - Raw structured JSON from `/api/gemini/recognize`.
 * @param productNames - Known product names in the seller's catalog.
 * @returns Validated `RecognitionResult`.
 */
export function validateRecognitionResult(
  raw: Partial<RecognitionResult>,
  productNames: string[]
): RecognitionResult {
  logFunctionCall('validateRecognitionResult', {
    candidate: raw.productName ?? null,
    confidence: raw.confidence ?? 0,
  });

  const candidate = typeof raw.productName === 'string' ? raw.productName.trim() : '';
  const matched = candidate
    ? productNames.find((name) => name.toLowerCase() === candidate.toLowerCase())
    : undefined;

  const rawConf = typeof raw.confidence === 'number' && Number.isFinite(raw.confidence)
    ? raw.confidence
    : 0;
  const clampedConf = Math.max(0, Math.min(1, Number(rawConf.toFixed(3))));

  return {
    productName: matched ?? null,
    confidence: matched ? clampedConf : 0,
  };
}

/**
 * Tracks consecutive high-confidence camera readings for Auto Co-Host.
 * Triggers a product switch only after `requiredStreak` (default 2) consecutive
 * readings exceed `threshold` (default 0.75) for the same product.
 */
export class AutoCohostStreakTracker {
  private lastProduct: string | null = null;
  private streak = 0;
  private readonly threshold: number;
  private readonly requiredStreak: number;

  /**
   * Construct an AutoCohostStreakTracker.
   *
   * @param threshold - Minimum confidence score required (default 0.75).
   * @param requiredStreak - Consecutive readings needed to switch (default 2).
   */
  constructor(
    threshold: number = APP_CONFIG.autoCohost.confidenceThreshold,
    requiredStreak: number = APP_CONFIG.autoCohost.consecutiveReadingsRequired
  ) {
    this.threshold = threshold;
    this.requiredStreak = requiredStreak;
  }

  /**
   * Record one camera recognition reading and determine whether to switch products.
   *
   * @param reading - Validated `RecognitionResult`.
   * @returns Current streak state and `shouldSwitchTo` product name if threshold met.
   */
  record(reading: RecognitionResult): {
    streak: number;
    candidate: string | null;
    shouldSwitchTo: string | null;
  } {
    logFunctionCall('AutoCohostStreakTracker.record', {
      productName: reading.productName,
      confidence: reading.confidence,
    });

    if (!reading.productName || reading.confidence <= this.threshold) {
      this.lastProduct = null;
      this.streak = 0;
      return { streak: 0, candidate: null, shouldSwitchTo: null };
    }

    if (this.lastProduct && this.lastProduct.toLowerCase() === reading.productName.toLowerCase()) {
      this.streak += 1;
    } else {
      this.lastProduct = reading.productName;
      this.streak = 1;
    }

    const shouldSwitchTo = this.streak >= this.requiredStreak ? this.lastProduct : null;
    return {
      streak: this.streak,
      candidate: this.lastProduct,
      shouldSwitchTo,
    };
  }

  /**
   * Reset the consecutive reading streak.
   */
  reset(): void {
    logFunctionCall('AutoCohostStreakTracker.reset');
    this.lastProduct = null;
    this.streak = 0;
  }
}
