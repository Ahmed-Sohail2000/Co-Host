/**
 * Pure Camera Co-Host Streak & Part Spotlight Tracker
 *
 * Feature Overview:
 * Implements the deterministic state machine for Gemini's live camera watcher:
 * - Tracks consecutive readings of a different held product with confidence >= 0.75.
 *   After 3 consecutive frames in a row, emits a switch suggestion (`suggestProductId`).
 * - Tracks consecutive stable `partInView` readings on the currently pinned
 *   product. After 2 stable frames, emits `softSpotlightPart` (ring only, no card).
 * - Decoupled from React & MediaStream APIs so it can be unit-tested via `node:test`.
 *
 * Use Cases:
 * - Preventing flicker or false product switches during live broadcasts.
 * - Softly spotlighting the exact part a seller holds up to the camera.
 */

import { APP_CONFIG } from '../config/appConfig';
import type { CameraWatchResult } from '../types/cohost';
import { logFunctionCall } from '../utils/logger';

export interface CameraTrackerOutput {
  suggestProductId: string | null;
  productStreak: number;
  softSpotlightPart: string | null;
  partStreak: number;
}

export class CameraCoHostTracker {
  private lastCandidateProductId: string | null = null;
  private productStreak = 0;

  private lastPartInView: string | null = null;
  private partStreak = 0;

  private readonly productThreshold: number;
  private readonly productFramesRequired: number;
  private readonly partFramesRequired: number;

  /**
   * Create a new Camera Co-Host tracker with configurable thresholds.
   *
   * @param productThreshold - Minimum confidence for product switch (default 0.75).
   * @param productFramesRequired - Consecutive frames to suggest switching (default 3).
   * @param partFramesRequired - Consecutive stable frames to soft-spotlight a part (default 2).
   */
  constructor(
    productThreshold = APP_CONFIG.autoCohost.confidenceThreshold,
    productFramesRequired = APP_CONFIG.autoCohost.consecutiveReadingsRequired,
    partFramesRequired = APP_CONFIG.autoCohost.partSpotlightFramesRequired
  ) {
    this.productThreshold = productThreshold;
    this.productFramesRequired = productFramesRequired;
    this.partFramesRequired = partFramesRequired;
  }

  /**
   * Reset both product and part streaks (called when pinning a new product or pausing).
   */
  reset(): void {
    logFunctionCall('CameraCoHostTracker.reset');
    this.lastCandidateProductId = null;
    this.productStreak = 0;
    this.lastPartInView = null;
    this.partStreak = 0;
  }

  /**
   * Process a new Gemini camera-watch reading against the currently pinned product ID.
   *
   * @param reading - Structured `CameraWatchResult` from `/api/gemini/camera-watch`.
   * @param activeProductId - Currently pinned product ID.
   * @returns Product switch suggestion and/or soft part spotlight decision.
   */
  record(reading: CameraWatchResult, activeProductId: string): CameraTrackerOutput {
    logFunctionCall('CameraCoHostTracker.record', {
      productId: reading.productId,
      confidence: reading.confidence,
      partInView: reading.partInView,
      holding: reading.holding,
      activeProductId,
    });

    let suggestProductId: string | null = null;
    if (
      reading.holding &&
      reading.productId &&
      reading.productId !== 'none' &&
      reading.productId !== activeProductId &&
      reading.confidence >= this.productThreshold
    ) {
      if (this.lastCandidateProductId === reading.productId) {
        this.productStreak += 1;
      } else {
        this.lastCandidateProductId = reading.productId;
        this.productStreak = 1;
      }
      if (this.productStreak >= this.productFramesRequired) {
        suggestProductId = reading.productId;
      }
    } else {
      this.lastCandidateProductId = null;
      this.productStreak = 0;
    }

    let softSpotlightPart: string | null = null;
    if (
      reading.productId === activeProductId &&
      reading.partInView &&
      reading.confidence >= 0.55
    ) {
      if (this.lastPartInView === reading.partInView) {
        this.partStreak += 1;
      } else {
        this.lastPartInView = reading.partInView;
        this.partStreak = 1;
      }
      if (this.partStreak >= this.partFramesRequired) {
        softSpotlightPart = reading.partInView;
      }
    } else {
      this.lastPartInView = null;
      this.partStreak = 0;
    }

    return {
      suggestProductId,
      productStreak: this.productStreak,
      softSpotlightPart,
      partStreak: this.partStreak,
    };
  }
}
