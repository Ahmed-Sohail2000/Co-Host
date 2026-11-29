/**
 * Photo Reveal & Product Zone Snap Helpers for Co-Host Studio (`src/services/photoReveal.ts`)
 *
 * Feature Overview:
 * Pure deterministic math for the F13 Drawing ↔ Photo wipe slider (`0..100%`),
 * keyboard hotkeys (`P` flip, `[` / `]` step by 10%), and the four product zone
 * snap presets (`Shift+1..4`: Lower-Right, Lower-Left, Bottom Dock, Hero Focus).
 *
 * Live Show Use Cases:
 * - Wiping seamlessly between the crisp F13 vector diagram and the aligned real-life
 *   product photo while keeping labels and the teal pointing ring locked on top.
 * - Snapping the product zone cleanly to any non-face quadrant on `9:16` or `16:9`.
 *
 * Inputs / Outputs:
 * - Pure functions exported for UI components and `node:test` unit testing.
 *
 * Partners Used:
 * - F13 Espresso (`photo: true` 1:1 aligned raster + SVG output).
 */

import { APP_CONFIG, PRODUCT_ZONE_PRESETS, type ProductZonePresetId } from '../config';
import type { StageAspect } from '../types/cohost';

/**
 * Clamp a Drawing ↔ Photo wipe percentage into `[0, 100]`.
 *
 * @param pct - Raw percentage number.
 * @returns Integer percentage between `0` (pure drawing) and `100` (pure photo).
 */
export function clampPhotoBlend(pct: number): number {
  if (!Number.isFinite(pct)) return 0;
  return Math.max(0, Math.min(100, Math.round(pct)));
}

/**
 * Flip Drawing ↔ Photo blend for the `P` hotkey (`>= 50` -> `0`, `< 50` -> `100`).
 *
 * @param currentPct - Current blend percentage.
 * @returns `0` or `100`.
 */
export function flipPhotoBlend(currentPct: number): number {
  return clampPhotoBlend(currentPct) >= 50 ? 0 : 100;
}

/**
 * Step Drawing ↔ Photo blend by `±stepPct` (default 10% for `[` and `]`).
 *
 * @param currentPct - Current blend percentage.
 * @param direction - `-1` for `[` (more drawing) or `1` for `]` (more photo).
 * @param stepPct - Optional step size (defaults to `APP_CONFIG.photoReveal.stepPct`).
 * @returns Clamped next percentage.
 */
export function stepPhotoBlend(
  currentPct: number,
  direction: -1 | 1,
  stepPct = APP_CONFIG.photoReveal.stepPct
): number {
  return clampPhotoBlend(currentPct + direction * stepPct);
}

/**
 * Resolve stage box placement percentages (`leftPct`, `topPct`, `widthPct`) for
 * a snap preset (`Shift+1..4`) and stage aspect (`vertical` or `landscape`).
 *
 * @param presetId - Target preset (`'right' | 'left' | 'bottom' | 'full'`).
 * @param aspect - Current stage aspect ratio.
 * @returns Positioning percentages inside the video frame.
 */
export function getProductZonePresetBox(
  presetId: ProductZonePresetId,
  aspect: StageAspect
): { leftPct: number; topPct: number; widthPct: number } {
  const found =
    PRODUCT_ZONE_PRESETS.find((p) => p.id === presetId) ?? PRODUCT_ZONE_PRESETS[0];
  return aspect === 'vertical' ? { ...found.vertical } : { ...found.landscape };
}

/**
 * Map a Shift+digit (`1`..`4`) key press to its corresponding snap preset ID.
 *
 * @param digit - Digit string `'1'`, `'2'`, `'3'`, or `'4'`.
 * @returns Matching `ProductZonePresetId` or `null`.
 */
export function presetIdFromShiftDigit(digit: string): ProductZonePresetId | null {
  switch (digit) {
    case '1':
      return 'right';
    case '2':
      return 'left';
    case '3':
      return 'bottom';
    case '4':
      return 'full';
    default:
      return null;
  }
}
