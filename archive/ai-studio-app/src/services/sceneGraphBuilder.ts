/**
 * Deterministic SVG Scene Graph Builder for Co-Host
 *
 * Feature Overview:
 * Parses any rendered sanitized SVG purely in code (never AI) to build a compact
 * semantic spatial map (`SceneGraph`) of `{ labels: [{ id, text, bbox%, anchor%,
 * viaLine, isTitle, isNumber }] }`.
 * - Measures `<text>` elements via `getBoundingClientRect` and leader lines
 *   (`<line>`, short `<path>`, `<polyline>`) via `getScreenCTM`.
 * - Merges vertically stacked multi-line labels (such as `"Laptop"` + `"pocket"`
 *   into `"Laptop pocket"` and `"Padded"` + `"strap"` into `"Padded strap"`).
 * - Resolves each label's `anchor` to the far end of the closest leader line
 *   originating near the label's bounding box, or falls back to the label centre.
 * - Provides `sceneForAI(scene)` so Gemini receives ONLY clean JSON coordinates
 *   and label text—never raw SVG markup.
 *
 * Use Cases:
 * - Rendering clickable part chips on the LIVE host screen.
 * - Positioning the live spotlight ring in the host preview to mirror OBS.
 * - Feeding grounded label inventories to Gemini ANSWER and AUDIO DESCRIPTION.
 */

import { logFunctionCall } from '../utils/logger';
import type { SceneForAI, SceneGraph, SceneLabel } from '../types/cohost';
import { assignShapesToLabels, type ShapeBox } from './partDetachLogic';

export interface RawTextBox {
  index: number;
  text: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface RawSegment {
  elementIndex?: number;
  p1: { x: number; y: number };
  p2: { x: number; y: number };
}

const PURE_NUMBER_REGEX = /^[\d.,−+\-%°€$£\s/]+$/;

/**
 * Pure geometry implementation of scene-graph construction, decoupled from DOM
 * APIs so multi-line merging, leader-line anchor resolution, and part-shape
 * clustering are verified deterministically via `node:test`.
 *
 * @param params - Measured stage dimensions, viewBox, text boxes, line segments, and optional shape boxes.
 * @returns Percentage-normalized `SceneGraph`.
 */
export function buildSceneGraphFromGeometry(params: {
  viewBox: { x: number; y: number; width: number; height: number };
  stageWidth: number;
  stageHeight: number;
  textBoxes: RawTextBox[];
  leaderSegments: RawSegment[];
  shapeBoxes?: ShapeBox[];
}): SceneGraph {
  logFunctionCall('buildSceneGraphFromGeometry', {
    stageWidth: params.stageWidth,
    stageHeight: params.stageHeight,
    textCount: params.textBoxes.length,
    segmentCount: params.leaderSegments.length,
    shapeCount: params.shapeBoxes?.length ?? 0,
  });

  const stageW = Math.max(1, params.stageWidth);
  const stageH = Math.max(1, params.stageHeight);

  const sortedTexts = params.textBoxes
    .filter((item) => item.text.trim().length > 0 && item.w > 0 && item.h > 0)
    .sort((a, b) => a.y - b.y || a.x - b.x);

  interface MergedBox {
    text: string;
    x: number;
    y: number;
    w: number;
    h: number;
    lineH: number;
    lineCount: number;
    textElementIndices: number[];
  }

  const merged: MergedBox[] = [];
  for (const item of sortedTexts) {
    const parent = merged.find((prev) => {
      const verticalGap = item.y - (prev.y + prev.h);
      const isDirectlyBelow = verticalGap >= -item.h * 0.25 && verticalGap < item.h * 0.65;
      const horizontalOverlap = item.x < prev.x + prev.w + 10 && item.x + item.w > prev.x - 10;
      const similarHeight = Math.abs(item.h - prev.lineH) < Math.max(item.h, prev.lineH) * 0.35;
      return isDirectlyBelow && horizontalOverlap && similarHeight;
    });

    if (parent) {
      parent.text = `${parent.text} ${item.text.trim()}`;
      const rightEdge = Math.max(parent.x + parent.w, item.x + item.w);
      parent.x = Math.min(parent.x, item.x);
      parent.w = rightEdge - parent.x;
      parent.h = item.y + item.h - parent.y;
      parent.lineCount += 1;
      parent.textElementIndices.push(item.index);
    } else {
      merged.push({
        text: item.text.trim(),
        x: item.x,
        y: item.y,
        w: item.w,
        h: item.h,
        lineH: item.h,
        lineCount: 1,
        textElementIndices: [item.index],
      });
    }
  }

  const heights = merged.map((m) => m.lineH).sort((a, b) => a - b);
  const medianLineH = heights[Math.floor(heights.length / 2)] || 0;
  const tol = Math.max(12, stageW * 0.06);

  const labels: SceneLabel[] = merged.map((o, i) => {
    const distToBox = (p: { x: number; y: number }) =>
      Math.hypot(
        Math.max(o.x - p.x, 0, p.x - (o.x + o.w)),
        Math.max(o.y - p.y, 0, p.y - (o.y + o.h))
      );

    let bestAnchor: { x: number; y: number } | null = null;
    let bestNear = Number.POSITIVE_INFINITY;
    let bestLeaderIndex: number | undefined;

    for (const seg of params.leaderSegments) {
      const dp = distToBox(seg.p1);
      const dq = distToBox(seg.p2);
      const near = Math.min(dp, dq);
      const farDist = Math.max(dp, dq);
      const farPoint = dp < dq ? seg.p2 : seg.p1;

      if (near > tol || farDist < tol * 1.4 || farDist > stageW * 0.72) {
        continue;
      }
      if (near < bestNear) {
        bestNear = near;
        bestAnchor = farPoint;
        bestLeaderIndex = seg.elementIndex;
      }
    }

    const anchor = bestAnchor ?? { x: o.x + o.w / 2, y: o.y + o.h / 2 };
    const isTitle = merged.length >= 3 && o.lineH > medianLineH * 1.4;
    const isNumber = PURE_NUMBER_REGEX.test(o.text);

    return {
      id: `L${i}`,
      text: o.text,
      bbox: {
        x: Number(((o.x / stageW) * 100).toFixed(2)),
        y: Number(((o.y / stageH) * 100).toFixed(2)),
        w: Number(((o.w / stageW) * 100).toFixed(2)),
        h: Number(((o.h / stageH) * 100).toFixed(2)),
      },
      anchor: {
        x: Number(((anchor.x / stageW) * 100).toFixed(2)),
        y: Number(((anchor.y / stageH) * 100).toFixed(2)),
      },
      viaLine: Boolean(bestAnchor),
      lineCount: o.lineCount,
      isTitle,
      isNumber,
      textElementIndices: o.textElementIndices,
      leaderElementIndices: bestLeaderIndex !== undefined ? [bestLeaderIndex] : [],
      shapeElementIndices: [],
    };
  });

  if (params.shapeBoxes && params.shapeBoxes.length > 0) {
    const shapeMap = assignShapesToLabels(labels, params.shapeBoxes, stageW, stageH);
    for (const label of labels) {
      label.shapeElementIndices = shapeMap[label.id] ?? [];
    }
  }

  return {
    viewBox: params.viewBox,
    labels,
  };
}

/**
 * Inspect a live rendered `SVGSVGElement` in the browser DOM using
 * `getBoundingClientRect` and `getScreenCTM` to produce its `SceneGraph`,
 * including deterministic part-group shape & leader element indices.
 *
 * @param svgEl - Mounted sanitized `SVGSVGElement`.
 * @returns Extracted `SceneGraph`.
 */
export function extractSceneGraphFromSvg(svgEl: SVGSVGElement): SceneGraph {
  logFunctionCall('extractSceneGraphFromSvg');

  const stageRect = svgEl.getBoundingClientRect();
  const vbAttr = svgEl.getAttribute('viewBox') || '0 0 800 800';
  const [vx = 0, vy = 0, vw = 800, vh = 800] = vbAttr
    .trim()
    .split(/[\s,]+/)
    .map(Number);

  if (!stageRect.width || !stageRect.height) {
    return { viewBox: { x: vx, y: vy, width: vw, height: vh }, labels: [] };
  }

  const textEls = Array.from(svgEl.querySelectorAll('text'));
  const textBoxes: RawTextBox[] = textEls.map((el, index) => {
    const r = el.getBoundingClientRect();
    return {
      index,
      text: (el.textContent ?? '').replace(/\s+/g, ' ').trim(),
      x: r.left - stageRect.left,
      y: r.top - stageRect.top,
      w: r.width,
      h: r.height,
    };
  });

  const pt = svgEl.createSVGPoint();
  const toStage = (el: SVGGraphicsElement, x: number, y: number) => {
    pt.x = x;
    pt.y = y;
    const ctm = el.getScreenCTM();
    if (!ctm) {
      return { x: 0, y: 0 };
    }
    const q = pt.matrixTransform(ctm);
    return { x: q.x - stageRect.left, y: q.y - stageRect.top };
  };

  const leaderSegments: RawSegment[] = [];
  const shapeEls = Array.from(
    svgEl.querySelectorAll<SVGGraphicsElement>('path, rect, circle, ellipse, polygon, polyline, line')
  );
  const leaderSet = new Set<number>();

  shapeEls.forEach((geom, idx) => {
    const tag = geom.tagName.toLowerCase();
    if (tag === 'line') {
      leaderSet.add(idx);
      leaderSegments.push({
        elementIndex: idx,
        p1: toStage(
          geom,
          Number(geom.getAttribute('x1') ?? 0),
          Number(geom.getAttribute('y1') ?? 0)
        ),
        p2: toStage(
          geom,
          Number(geom.getAttribute('x2') ?? 0),
          Number(geom.getAttribute('y2') ?? 0)
        ),
      });
      return;
    }

    if (tag === 'path' || tag === 'polyline') {
      const dAttr = geom.getAttribute('d') ?? '';
      if (tag === 'path') {
        const commands = dAttr.match(/[a-zA-Z]/g) ?? [];
        if (commands.length > 3 || /[zZ]/.test(dAttr)) {
          return;
        }
      }
      try {
        const geometryEl = geom as unknown as SVGGeometryElement;
        const totalLen = geometryEl.getTotalLength();
        if (!totalLen || totalLen <= 2) {
          return;
        }
        const p0 = geometryEl.getPointAtLength(0);
        const p1 = geometryEl.getPointAtLength(totalLen);
        leaderSet.add(idx);
        leaderSegments.push({
          elementIndex: idx,
          p1: toStage(geom, p0.x, p0.y),
          p2: toStage(geom, p1.x, p1.y),
        });
      } catch {
        // Ignore non-measurable geometry elements.
      }
    }
  });

  const shapeBoxes: ShapeBox[] = shapeEls.map((el, index) => {
    const r = el.getBoundingClientRect();
    return {
      index,
      tag: el.tagName.toLowerCase(),
      x: r.left - stageRect.left,
      y: r.top - stageRect.top,
      w: r.width,
      h: r.height,
      isLeader: leaderSet.has(index),
    };
  });

  return buildSceneGraphFromGeometry({
    viewBox: { x: vx, y: vy, width: vw, height: vh },
    stageWidth: stageRect.width,
    stageHeight: stageRect.height,
    textBoxes,
    leaderSegments,
    shapeBoxes,
  });
}

/**
 * Convert a full `SceneGraph` into the minimal JSON payload sent to Gemini.
 * Strips numeric labels and internal element indices so Gemini sees only clean
 * structured geometry and text—never raw SVG.
 *
 * @param scene - Extracted `SceneGraph`.
 * @returns Compact `SceneForAI` payload.
 */
export function sceneForAI(scene: SceneGraph): SceneForAI {
  logFunctionCall('sceneForAI', { labelCount: scene.labels.length });
  return {
    labels: scene.labels
      .filter((l) => !l.isNumber)
      .map(({ id, text, bbox, anchor, isTitle }) => ({
        id,
        text,
        bbox,
        anchor,
        isTitle,
      })),
  };
}

/**
 * Return interactive product part labels (excluding titles and pure numbers)
 * sorted top-to-bottom by anchor Y coordinate for audio descriptions and chips.
 *
 * @param scene - Extracted `SceneGraph`.
 * @returns Ordered list of selectable product parts.
 */
export function getPartLabelsTopToBottom(scene: SceneGraph): SceneLabel[] {
  return scene.labels
    .filter((l) => !l.isTitle && !l.isNumber)
    .sort((a, b) => a.anchor.y - b.anchor.y || a.anchor.x - b.anchor.x);
}
