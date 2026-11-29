/**
 * Sanitized SVG Overlay Preview & Interactive Part Chips for Co-Host
 *
 * Feature Overview:
 * Renders the active product's F13 vector drawing safely via `sanitizeSvgToElement`,
 * deterministically computes its `SceneGraph` (`extractSceneGraphFromSvg`) in code
 * (never AI), mirrors the OBS overlay's pulsing spotlight ring + radial focus
 * mask + answer card preview, and renders clickable part chips below the drawing.
 * Clicking any part chip immediately highlights that exact label text locally
 * and pushes `POST /api/state` + `POST /api/event` to OBS and ClickHouse.
 *
 * Use Cases:
 * - Instant host control during a live stream ("click a chip -> ring lights up in OBS").
 * - Confirming multi-line label merging ("Laptop pocket", "Padded strap") and
 *   leader-line anchor alignment right inside the host panel.
 * - Previewing the text-only verified answer or plain-text buy card shown on stream.
 */

import { Crosshair, ImageOff, Sparkles } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  extractSceneGraphFromSvg,
  getPartLabelsTopToBottom,
} from '../services/sceneGraphBuilder';
import { sanitizeSvgToElement } from '../services/svgSanitizer';
import type { OverlayCardPayload, Product, SceneGraph, SceneLabel } from '../types/cohost';
import { logFunctionCall } from '../utils/logger';

interface OverlayPreviewProps {
  product: Product;
  svgMarkup: string;
  overlayVisible: boolean;
  activeHighlight: string | null;
  activeCard: OverlayCardPayload | null;
  askedBy: string | null;
  onSceneReady: (scene: SceneGraph) => void;
  onHighlightPart: (label: SceneLabel | null) => void;
  onGoToProducts: () => void;
}

/**
 * Render the sanitized F13 drawing preview, live spotlight ring, OBS card
 * mirror, and clickable part highlight chips.
 *
 * @param props - Active product, SVG markup, highlight/card state, and callbacks.
 * @returns Preview section element.
 */
export function OverlayPreview({
  product,
  svgMarkup,
  overlayVisible,
  activeHighlight,
  activeCard,
  askedBy,
  onSceneReady,
  onHighlightPart,
  onGoToProducts,
}: OverlayPreviewProps) {
  const svgHostRef = useRef<HTMLDivElement | null>(null);
  const [scene, setScene] = useState<SceneGraph>({
    viewBox: { x: 0, y: 0, width: 800, height: 800 },
    labels: [],
  });
  const [parseError, setParseError] = useState<string | null>(null);

  // Mount sanitized SVG and extract deterministic scene graph after paint.
  useEffect(() => {
    const host = svgHostRef.current;
    if (!host) {
      return;
    }

    host.replaceChildren();
    setParseError(null);

    if (!svgMarkup) {
      const emptyScene: SceneGraph = {
        viewBox: { x: 0, y: 0, width: 800, height: 800 },
        labels: [],
      };
      setScene(emptyScene);
      onSceneReady(emptyScene);
      return;
    }

    let mountedSvg: SVGSVGElement;
    try {
      mountedSvg = sanitizeSvgToElement(svgMarkup);
      mountedSvg.setAttribute('class', 'block h-auto w-full select-none');
      host.appendChild(mountedSvg);
    } catch (err) {
      setParseError(err instanceof Error ? err.message : 'Unable to sanitize SVG.');
      const emptyScene: SceneGraph = {
        viewBox: { x: 0, y: 0, width: 800, height: 800 },
        labels: [],
      };
      setScene(emptyScene);
      onSceneReady(emptyScene);
      return;
    }

    const measure = () => {
      const extracted = extractSceneGraphFromSvg(mountedSvg);
      setScene(extracted);
      onSceneReady(extracted);
    };

    const rafId = window.requestAnimationFrame(() => {
      window.setTimeout(measure, 40);
    });

    const resizeObserver = new ResizeObserver(() => {
      measure();
    });
    resizeObserver.observe(host);

    return () => {
      window.cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
    };
  }, [svgMarkup, onSceneReady]);

  const partLabels = useMemo(() => getPartLabelsTopToBottom(scene), [scene]);

  const highlightedLabel = useMemo(() => {
    if (!activeHighlight) {
      return null;
    }
    return (
      scene.labels.find(
        (label) => label.text.toLowerCase() === activeHighlight.toLowerCase()
      ) ?? null
    );
  }, [scene, activeHighlight]);

  // Apply SVG text highlight class to the matching merged label elements.
  useEffect(() => {
    const host = svgHostRef.current;
    if (!host) {
      return;
    }
    const textEls = Array.from(host.querySelectorAll('text'));
    textEls.forEach((el) => el.classList.remove('cohost-svg-highlight'));

    if (highlightedLabel) {
      highlightedLabel.textElementIndices.forEach((idx) => {
        const node = textEls[idx];
        if (node) {
          node.classList.add('cohost-svg-highlight');
        }
      });
    }
  }, [highlightedLabel, svgMarkup]);

  const handleChipClick = (label: SceneLabel) => {
    logFunctionCall('OverlayPreview.handleChipClick', { label: label.text });
    onHighlightPart(label);
  };

  return (
    <section
      aria-label="Overlay preview and parts"
      className="flex flex-col gap-5 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
    >
      {/* Header row with clean unboxed metadata */}
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-200 pb-3 dark:border-slate-800">
        <div className="flex flex-wrap items-baseline gap-2.5">
          <h2 className="font-display text-lg font-semibold text-slate-950 dark:text-white">
            {product.name}
          </h2>
          <span className="font-mono-tabular text-base font-semibold text-blue-600 dark:text-blue-400">
            {product.price}
          </span>
        </div>
        <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
          <span
            className={`font-semibold ${
              overlayVisible
                ? 'text-emerald-700 dark:text-emerald-400'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            {overlayVisible ? 'Overlay Live' : 'Overlay Hidden'}
          </span>
          <span aria-hidden="true">·</span>
          <span className="tabular-nums">
            {partLabels.length} {partLabels.length === 1 ? 'part' : 'parts'} mapped
          </span>
        </div>
      </div>

      {/* Sanitized SVG stage with spotlight ring mirroring OBS */}
      {svgMarkup ? (
        <div className="relative mx-auto w-full max-w-[390px] overflow-hidden rounded-lg border border-slate-200 bg-white p-2.5 dark:border-slate-700">
          <div className="relative">
            <div ref={svgHostRef} data-testid="overlay-svg-host" />

            {/* Radial focus mask matching overlay.html */}
            {highlightedLabel && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 transition-opacity duration-300"
                style={{
                  background: `radial-gradient(circle at ${highlightedLabel.anchor.x}% ${highlightedLabel.anchor.y}%, transparent 46px, rgba(255,255,255,0.58) 50px)`,
                }}
              />
            )}

            {/* Pulsing anchor spotlight ring */}
            {highlightedLabel && (
              <div
                data-testid="spotlight-ring"
                aria-hidden="true"
                className="cohost-spotlight-ring pointer-events-none absolute h-12 w-12 rounded-full border-[4px] border-red-600 shadow-md"
                style={{
                  left: `${highlightedLabel.anchor.x}%`,
                  top: `${highlightedLabel.anchor.y}%`,
                }}
              />
            )}
          </div>
          {parseError && (
            <p role="alert" className="mt-2 text-xs font-medium text-red-600">
              {parseError}
            </p>
          )}
        </div>
      ) : (
        <div className="flex min-h-[260px] flex-col items-center justify-center rounded-lg border border-dashed border-slate-300 bg-slate-50 px-6 py-10 text-center dark:border-slate-700 dark:bg-slate-950">
          <ImageOff className="h-8 w-8 text-slate-400" aria-hidden="true" />
          <p className="mt-3 text-sm font-medium text-slate-900 dark:text-slate-100">
            No F13 drawing attached for this product yet
          </p>
          <p className="mt-1 max-w-sm text-xs text-slate-600 dark:text-slate-400">
            Generate a labelled vector overlay from a product photo or pick a saved drawing from your local cache.
          </p>
          <button
            type="button"
            onClick={onGoToProducts}
            className="mt-4 inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-blue-700 cursor-pointer"
          >
            <Sparkles className="h-4 w-4" aria-hidden="true" />
            <span>Open Products to create overlay</span>
          </button>
        </div>
      )}

      {/* OBS Answer Card mirror (strictly text-only React bindings, never innerHTML) */}
      {activeCard && activeCard.text && (
        <div
          data-testid="overlay-answer-card"
          className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3.5 dark:border-slate-700 dark:bg-slate-950"
        >
          <p className="text-sm font-medium text-slate-950 dark:text-white">{activeCard.text}</p>
          <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
            <span
              className={`font-semibold ${
                activeCard.source
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : 'text-blue-700 dark:text-blue-400'
              }`}
            >
              {activeCard.source ? `Verified · ${activeCard.source}` : 'Seller info'}
            </span>
            {askedBy && (
              <>
                <span aria-hidden="true">·</span>
                <span>Asked by @{askedBy}</span>
              </>
            )}
            {activeHighlight && (
              <>
                <span aria-hidden="true">·</span>
                <span>Part: {activeHighlight}</span>
              </>
            )}
          </div>
        </div>
      )}

      {/* Clickable Part Chips */}
      <div>
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Product parts
          </h3>
          {activeHighlight && (
            <button
              type="button"
              onClick={() => onHighlightPart(null)}
              className="text-xs font-medium text-slate-600 underline-offset-2 hover:text-slate-950 hover:underline cursor-pointer dark:text-slate-400 dark:hover:text-white"
            >
              Clear highlight
            </button>
          )}
        </div>
        <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
          Click any part to ring it immediately on the OBS overlay.
        </p>

        {partLabels.length > 0 ? (
          <div
            data-testid="part-chips"
            className="mt-3 flex flex-wrap gap-2"
          >
            {partLabels.map((label) => {
              const isSelected =
                activeHighlight !== null &&
                activeHighlight.toLowerCase() === label.text.toLowerCase();
              return (
                <button
                  key={label.id}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => handleChipClick(label)}
                  className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border px-3.5 py-2 text-sm font-medium whitespace-nowrap transition-colors cursor-pointer ${
                    isSelected
                      ? 'border-red-600 bg-red-600 text-white shadow-xs'
                      : 'border-slate-300 bg-white text-slate-900 hover:border-blue-500 hover:bg-blue-50/60 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:hover:border-blue-400 dark:hover:bg-slate-800'
                  }`}
                >
                  <Crosshair className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{label.text}</span>
                </button>
              );
            })}
          </div>
        ) : (
          <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
            Parts will appear here once an F13 labelled SVG is loaded.
          </p>
        )}
      </div>
    </section>
  );
}
