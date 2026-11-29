/**
 * Pure Stage Geometry, Part-Group Clustering & Detach/Attach Logic (`src/services/partDetachLogic.ts`)
 *
 * Feature Overview:
 * Decoupled, deterministic geometry and interaction math for Co-Host Studio's
 * interactive F13 stage canvas (zero AI calls, 100% unit-testable via `node:test`):
 * - `clampDrawingFramePosition`: keeps an F13 drawing freely movable anywhere
 *   across the entire stage frame (in both 16:9 and 9:16), clamping ONLY so at
 *   least `40 px` remains visible on every edge.
 * - `assignShapesToLabels`: deterministically clusters SVG shapes into part
 *   groups by matching each non-background, non-body shape to the label whose
 *   leader-line anchor falls inside or nearest to that shape's bounding box.
 * - `computeExplodeOffsets`: computes radial outward offsets for `Explode` mode
 *   so every part detaches cleanly along its anchor direction from center.
 * - `shouldSnapAttach`: determines whether releasing a dragged part within
 *   `24 px` of its ghost snaps it back into place.
 * - `formatStreamDuration`: formats elapsed seconds into mono `hh:mm:ss`.
 *
 * Live Show Use Cases:
 * - Dragging `"Padded strap"` or `"Laptop pocket"` off the backpack to inspect
 *   it live, then snapping it back within 24 px or pressing `R` to reset all.
 * - Dragging the F13 drawing anywhere on the 16:9 or 9:16 frame without getting
 *   stuck or jumping when toggling aspect ratios.
 *
 * Inputs / Outputs:
 * - Pure geometric inputs (percentages, pixel rects, bounding boxes, viewBox).
 * - Deterministic clamped coordinates, part-to-shape maps, and explode offsets.
 *
 * Partners Used:
 * - F13 Espresso (SVG primitives & leader lines), OBS Studio (synced `view.parts`).
 */

import { APP_CONFIG } from '../config.ts';
import type { PartOffset, SceneLabel } from '../types/cohost';

export interface ShapeBox {
  index: number;
  tag: string;
  x: number;
  y: number;
  w: number;
  h: number;
  isLeader?: boolean;
}

export interface DrawingFrameBox {
  leftPct: number;
  topPct: number;
  widthPct: number;
}

/**
 * Clamp the F13 drawing card position in frame percentages so it can travel
 * freely across the ENTIRE frame (16:9 or 9:16) while always keeping at least
 * `minVisiblePx` (default `40 px`) inside the visible stage bounds.
 *
 * @param leftPct - Desired left offset as percentage of frame width.
 * @param topPct - Desired top offset as percentage of frame height.
 * @param widthPct - Card width as percentage of frame width.
 * @param frameWidthPx - Current stage frame pixel width.
 * @param frameHeightPx - Current stage frame pixel height.
 * @param cardHeightPx - Estimated card pixel height (defaults to square width).
 * @param minVisiblePx - Minimum visible edge overlap in pixels (default 40).
 * @returns Clamped `{ leftPct, topPct, widthPct }`.
 */
export function clampDrawingFramePosition(
  leftPct: number,
  topPct: number,
  widthPct: number,
  frameWidthPx: number,
  frameHeightPx: number,
  cardHeightPx?: number,
  minVisiblePx: number = APP_CONFIG.stage.minVisiblePx
): DrawingFrameBox {
  const safeW = Math.max(120, frameWidthPx);
  const safeH = Math.max(120, frameHeightPx);
  const clampedWidthPct = Math.max(18, Math.min(96, widthPct));
  const cardW = (clampedWidthPct / 100) * safeW;
  const cardH = Math.max(80, cardHeightPx ?? cardW);

  const minLeftPx = -(cardW - minVisiblePx);
  const maxLeftPx = safeW - minVisiblePx;
  const minTopPx = -(cardH - minVisiblePx);
  const maxTopPx = safeH - minVisiblePx;

  const rawLeftPx = (leftPct / 100) * safeW;
  const rawTopPx = (topPct / 100) * safeH;

  const clampedLeftPx = Math.max(minLeftPx, Math.min(maxLeftPx, rawLeftPx));
  const clampedTopPx = Math.max(minTopPx, Math.min(maxTopPx, rawTopPx));

  return {
    leftPct: Number(((clampedLeftPx / safeW) * 100).toFixed(2)),
    topPct: Number(((clampedTopPx / safeH) * 100).toFixed(2)),
    widthPct: Number(clampedWidthPct.toFixed(2)),
  };
}

/**
 * Determine whether a dragged detached part is close enough to its ghost origin
 * (`<= thresholdPx`, default 24 px) to snap back and attach.
 *
 * @param dxPx - Horizontal displacement from ghost in screen pixels.
 * @param dyPx - Vertical displacement from ghost in screen pixels.
 * @param thresholdPx - Snap distance threshold in pixels (default 24).
 * @returns True if the part should snap back to `{ dx: 0, dy: 0 }`.
 */
export function shouldSnapAttach(
  dxPx: number,
  dyPx: number,
  thresholdPx: number = APP_CONFIG.parts.attachSnapPx
): boolean {
  return Math.hypot(dxPx, dyPx) <= thresholdPx;
}

/**
 * Deterministically assign SVG shape elements to product part labels based on
 * bounding-box containment and nearest-distance to each label's leader anchor.
 * Excludes full-canvas background rects and the main body container shape so
 * detaching a part lifts only that part's shapes + leader + label while the
 * product body remains anchored behind it.
 *
 * @param labels - Non-title, non-number `SceneLabel[]`.
 * @param shapes - Measured SVG shape boxes in stage pixel coordinates.
 * @param stageWidth - Rendered SVG width in pixels.
 * @param stageHeight - Rendered SVG height in pixels.
 * @returns Map of `label.id` -> array of shape indices belonging to that part.
 */
export function assignShapesToLabels(
  labels: SceneLabel[],
  shapes: ShapeBox[],
  stageWidth: number,
  stageHeight: number
): Record<string, number[]> {
  const result: Record<string, number[]> = {};
  const partLabels = labels.filter((l) => !l.isTitle && !l.isNumber);
  for (const label of partLabels) {
    result[label.id] = [];
  }
  if (partLabels.length === 0 || shapes.length === 0 || stageWidth <= 0 || stageHeight <= 0) {
    return result;
  }

  const stageArea = stageWidth * stageHeight;
  // Identify the main body container (largest non-background closed shape covering >16% of canvas)
  // so it stays fixed as the "body" during Build and Detach animations.
  let mainBodyIdx = -1;
  let largestNonBgArea = 0;
  for (const s of shapes) {
    if (s.isLeader) continue;
    const area = s.w * s.h;
    const areaRatio = area / stageArea;
    if (areaRatio >= 0.72) continue; // Full-canvas background rect
    if (areaRatio >= 0.16 && area > largestNonBgArea) {
      largestNonBgArea = area;
      mainBodyIdx = s.index;
    }
  }

  const anchors = partLabels.map((l) => ({
    id: l.id,
    x: (l.anchor.x / 100) * stageWidth,
    y: (l.anchor.y / 100) * stageHeight,
  }));

  const maxAttachDist = Math.hypot(stageWidth, stageHeight) * 0.28;

  for (const shape of shapes) {
    if (shape.isLeader || shape.index === mainBodyIdx) {
      continue;
    }
    const areaRatio = (shape.w * shape.h) / stageArea;
    if (areaRatio >= 0.72 || shape.w < 2 || shape.h < 2) {
      continue;
    }

    const pad = Math.max(6, stageWidth * 0.015);
    let bestLabelId: string | null = null;
    let bestScore = Number.POSITIVE_INFINITY;

    const cx = shape.x + shape.w / 2;
    const cy = shape.y + shape.h / 2;

    for (const anchor of anchors) {
      const inside =
        anchor.x >= shape.x - pad &&
        anchor.x <= shape.x + shape.w + pad &&
        anchor.y >= shape.y - pad &&
        anchor.y <= shape.y + shape.h + pad;

      const edgeDist = Math.hypot(
        Math.max(shape.x - anchor.x, 0, anchor.x - (shape.x + shape.w)),
        Math.max(shape.y - anchor.y, 0, anchor.y - (shape.y + shape.h))
      );
      const centerDist = Math.hypot(cx - anchor.x, cy - anchor.y);

      // Prefer shapes whose bounding box contains the anchor; break ties by center distance.
      const score = inside ? centerDist * 0.35 : edgeDist + centerDist * 0.25 + 30;
      if (score < bestScore && (inside || edgeDist <= maxAttachDist)) {
        bestScore = score;
        bestLabelId = anchor.id;
      }
    }

    if (bestLabelId) {
      result[bestLabelId].push(shape.index);
    }
  }

  return result;
}

/**
 * Compute radial outward part offsets (in SVG viewBox units) for `Explode` mode
 * so every part detaches cleanly away from the center of the drawing along its
 * anchor direction.
 *
 * @param labels - Scene labels from the active `SceneGraph`.
 * @param viewBoxWidth - SVG viewBox width (default 800).
 * @param viewBoxHeight - SVG viewBox height (default 800).
 * @param distanceUnits - Outward displacement magnitude in viewBox units.
 * @returns Map of `label.id` -> `{ dx, dy }`.
 */
export function computeExplodeOffsets(
  labels: SceneLabel[],
  viewBoxWidth = 800,
  viewBoxHeight = 800,
  distanceUnits: number = APP_CONFIG.parts.explodeDistanceUnits
): Record<string, PartOffset> {
  const offsets: Record<string, PartOffset> = {};
  const partLabels = labels.filter((l) => !l.isTitle && !l.isNumber);
  const scale = Math.min(viewBoxWidth, viewBoxHeight) / 800;
  const dist = distanceUnits * scale;

  partLabels.forEach((label, idx) => {
    let vx = label.anchor.x - 50;
    let vy = label.anchor.y - 50;
    const mag = Math.hypot(vx, vy);
    if (mag < 2) {
      // Fallback evenly spaced radial angle if anchor is dead center.
      const angle = (idx / Math.max(1, partLabels.length)) * Math.PI * 2 - Math.PI / 2;
      vx = Math.cos(angle);
      vy = Math.sin(angle);
    } else {
      vx /= mag;
      vy /= mag;
    }
    offsets[label.id] = {
      dx: Math.round(vx * dist),
      dy: Math.round(vy * dist),
    };
  });

  return offsets;
}

/**
 * Format elapsed live stream seconds into monospace `hh:mm:ss`.
 *
 * @param totalSeconds - Non-negative elapsed stream duration in seconds.
 * @returns Zero-padded `hh:mm:ss` string.
 */
export function formatStreamDuration(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(totalSeconds) ? totalSeconds : 0));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}
