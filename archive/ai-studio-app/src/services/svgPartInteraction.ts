/**
 * Interactive Movable SVG Parts & Animated Build Engine
 *
 * Feature Overview:
 * Enables live-shopping hosts to interactively drag and reposition individual
 * vector parts and `<text>` labels inside any F13 Espresso SVG directly on the
 * Live Stage, and to reset all custom offsets with one click.
 * - `screenDeltaToSvgDelta`: pure math converting pointer CSS pixel deltas into
 *   SVG `viewBox` units so dragging tracks 1:1 across 9:16 and 16:9 stages.
 * - `parseTranslateOffset` / `formatTranslateOffset`: parses and formats
 *   `translate(x, y)` transform attributes cleanly without losing precision.
 * - `findMovableSvgTarget`: resolves the closest draggable `<text>`, `<g>`, or
 *   vector shape (`path`, `rect`, `circle`, `ellipse`, `polygon`, `line`).
 * - `resetSvgPartOffsets`: removes all `data-cohost-moved` translate offsets.
 *
 * Use Cases:
 * - Adjusting an F13 callout label or exploded product part during a live show
 *   so it never overlaps the host's face or hands in OBS.
 * - Taking apart vector diagrams interactively as demonstrated in F13 Espresso.
 */

import { logFunctionCall } from '../utils/logger';

export interface SvgViewBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Offset2D {
  x: number;
  y: number;
}

const MOVABLE_TAGS = new Set([
  'text',
  'tspan',
  'g',
  'path',
  'rect',
  'circle',
  'ellipse',
  'polygon',
  'polyline',
  'line',
]);

/**
 * Convert a pointer movement delta in CSS screen pixels into SVG `viewBox`
 * coordinate units so dragging feels 1:1 regardless of stage zoom or aspect ratio.
 *
 * @param dxPx - Horizontal screen pixel delta.
 * @param dyPx - Vertical screen pixel delta.
 * @param rect - Rendered bounding box `{ width, height }` of the `<svg>` element.
 * @param viewBox - Parsed SVG `viewBox` dimensions.
 * @returns Delta `{ x, y }` in SVG coordinate units.
 */
export function screenDeltaToSvgDelta(
  dxPx: number,
  dyPx: number,
  rect: { width: number; height: number },
  viewBox: SvgViewBox
): Offset2D {
  if (!rect.width || !rect.height || !viewBox.width || !viewBox.height) {
    return { x: dxPx, y: dyPx };
  }
  const scaleX = viewBox.width / rect.width;
  const scaleY = viewBox.height / rect.height;
  return {
    x: Number((dxPx * scaleX).toFixed(2)),
    y: Number((dyPx * scaleY).toFixed(2)),
  };
}

/**
 * Parse an existing `translate(x, y)` value from an SVG `transform` attribute.
 *
 * @param transformAttr - Raw SVG `transform` attribute string or null.
 * @returns Parsed `{ x, y }` translation offset.
 */
export function parseTranslateOffset(transformAttr: string | null | undefined): Offset2D {
  if (!transformAttr) {
    return { x: 0, y: 0 };
  }
  const match = transformAttr.match(/translate\(\s*([-+]?\d*\.?\d+)(?:[\s,]+([-+]?\d*\.?\d+))?\s*\)/i);
  if (!match) {
    return { x: 0, y: 0 };
  }
  const x = Number(match[1]);
  const y = match[2] !== undefined ? Number(match[2]) : 0;
  return {
    x: Number.isFinite(x) ? x : 0,
    y: Number.isFinite(y) ? y : 0,
  };
}

/**
 * Merge a new `translate(x, y)` offset into an existing SVG `transform` string
 * while preserving any unrelated transforms (e.g. `rotate`, `scale`).
 *
 * @param existingTransform - Current `transform` attribute or null.
 * @param next - Desired `{ x, y }` offset.
 * @returns Updated SVG `transform` attribute string.
 */
export function formatTranslateOffset(
  existingTransform: string | null | undefined,
  next: Offset2D
): string {
  const rx = Number(next.x.toFixed(2));
  const ry = Number(next.y.toFixed(2));
  const translateToken = `translate(${rx}, ${ry})`;
  const base = (existingTransform || '').trim();
  if (!base) {
    return translateToken;
  }
  if (/translate\([^)]*\)/i.test(base)) {
    return base.replace(/translate\([^)]*\)/i, translateToken);
  }
  return `${translateToken} ${base}`;
}

/**
 * Locate the most meaningful movable SVG element from a pointer event target
 * inside `rootSvg` (preferring `<text>` for labels or closest child `<g>`/shape).
 *
 * @param target - Event target inside the SVG DOM.
 * @param rootSvg - Top-level `<svg>` container element.
 * @returns Movable `SVGElement` or null if outside a draggable part.
 */
export function findMovableSvgTarget(
  target: EventTarget | null,
  rootSvg: SVGSVGElement | null
): SVGElement | null {
  if (!target || !rootSvg || !(target instanceof Element)) {
    return null;
  }
  let node: Element | null = target;
  while (node && node !== rootSvg) {
    const tag = node.tagName.toLowerCase();
    if (tag === 'tspan' && node.parentElement && node.parentElement.tagName.toLowerCase() === 'text') {
      return node.parentElement as unknown as SVGElement;
    }
    if (tag === 'text') {
      return node as unknown as SVGElement;
    }
    if (MOVABLE_TAGS.has(tag)) {
      // If inside a dedicated non-root <g> group, move the group when dragging a primitive shape
      const parent = node.parentElement;
      if (
        parent &&
        parent !== (rootSvg as unknown as Element) &&
        parent.tagName.toLowerCase() === 'g' &&
        parent.children.length <= 16
      ) {
        return parent as unknown as SVGElement;
      }
      return node as unknown as SVGElement;
    }
    node = node.parentElement;
  }
  return null;
}

/**
 * Parse the active `viewBox` from an `SVGSVGElement`, falling back to its
 * rendered dimensions when no `viewBox` attribute is present.
 *
 * @param svg - Mounted `SVGSVGElement`.
 * @returns Normalized `SvgViewBox`.
 */
export function readSvgViewBox(svg: SVGSVGElement): SvgViewBox {
  const vb = svg.getAttribute('viewBox');
  if (vb) {
    const parts = vb
      .trim()
      .split(/[\s,]+/)
      .map(Number);
    if (parts.length === 4 && parts.every(Number.isFinite) && parts[2] > 0 && parts[3] > 0) {
      return { x: parts[0], y: parts[1], width: parts[2], height: parts[3] };
    }
  }
  const rect = svg.getBoundingClientRect();
  return { x: 0, y: 0, width: rect.width || 600, height: rect.height || 600 };
}

/**
 * Reset all user-moved SVG part transforms inside `rootSvg` back to their
 * original F13 Espresso positions.
 *
 * @param rootSvg - Mounted `SVGSVGElement`.
 * @returns Number of elements restored.
 */
export function resetSvgPartOffsets(rootSvg: SVGSVGElement | null): number {
  logFunctionCall('resetSvgPartOffsets');
  if (!rootSvg) {
    return 0;
  }
  const moved = rootSvg.querySelectorAll('[data-cohost-moved="true"]');
  let count = 0;
  moved.forEach((el) => {
    const orig = el.getAttribute('data-cohost-orig-transform');
    if (orig) {
      el.setAttribute('transform', orig);
    } else {
      el.removeAttribute('transform');
    }
    el.removeAttribute('data-cohost-moved');
    el.removeAttribute('data-cohost-orig-transform');
    count += 1;
  });
  return count;
}
