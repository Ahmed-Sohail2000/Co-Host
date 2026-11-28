/**
 * Interactive OBS SVG Overlay Monitor & Gradium Voice Label Explainer
 *
 * Feature Overview:
 * Visual, clutter-free center/right stage for inspecting and controlling the
 * live F13 vector overlay synced to OBS Studio:
 * - Mounts the Aikido-sanitized F13 SVG (`sanitizeSvgToElement`) and extracts
 *   its deterministic scene graph (`extractSceneGraphFromSvg`).
 * - Makes every `<text>` label directly clickable inside the SVG diagram AND
 *   renders a compact interactive Spotlight Parts bar below.
 * - Clicking any label immediately rings it on screen + OBS (`/api/state`) and
 *   triggers **Gradium Voice** to explain that exact part aloud, showing a
 *   concise speaking status bar with a Stop control.
 * - Displays Tavily-scraped verified source domains cleanly without verbose text.
 *
 * Use Cases:
 * - Tapping directly on SVG labels during a video-only live stream to let
 *   Gradium explain each part while OBS highlights it.
 */

import {
  Crosshair,
  Eye,
  EyeOff,
  Globe,
  ImageOff,
  Loader2,
  Radio,
  Sparkles,
  Square,
  Volume2,
  Wrench,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  extractSceneGraphFromSvg,
  getPartLabelsTopToBottom,
} from '../services/sceneGraphBuilder';
import { sanitizeSvgToElement } from '../services/svgSanitizer';
import type {
  OverlayCardPayload,
  Product,
  SceneGraph,
  SceneLabel,
  SupportedLang,
} from '../types/cohost';
import { logFunctionCall } from '../utils/logger';

interface F13ToolProgress {
  active: boolean;
  prompt: string;
  elapsedSec: number;
}

interface OverlayPreviewProps {
  product: Product;
  activeLang: SupportedLang;
  svgMarkup: string;
  overlayVisible: boolean;
  activeHighlight: string | null;
  activeCard: OverlayCardPayload | null;
  askedBy: string | null;
  isSpeakingLabel: boolean;
  isScrapingProduct: boolean;
  f13ToolProgress: F13ToolProgress | null;
  onShowOverlay: () => void;
  onHideOverlay: () => void;
  onSceneReady: (scene: SceneGraph) => void;
  onHighlightPart: (label: SceneLabel | null) => void;
  onStopVoice: () => void;
  onScrapeProductSpecs: () => void;
  onGoToProducts: () => void;
}

/**
 * Render the minimal, interactive F13 SVG Broadcast Monitor with direct SVG
 * label clicks, Gradium voice narration indicator, and Tavily spec trigger.
 *
 * @param props - Active product, SVG, highlight/voice states, and callbacks.
 * @returns Interactive overlay monitor section.
 */
export function OverlayPreview({
  product,
  activeLang,
  svgMarkup,
  overlayVisible,
  activeHighlight,
  activeCard,
  askedBy,
  isSpeakingLabel,
  isScrapingProduct,
  f13ToolProgress,
  onShowOverlay,
  onHideOverlay,
  onSceneReady,
  onHighlightPart,
  onStopVoice,
  onScrapeProductSpecs,
  onGoToProducts,
}: OverlayPreviewProps) {
  const svgHostRef = useRef<HTMLDivElement | null>(null);
  const [scene, setScene] = useState<SceneGraph>({
    viewBox: { x: 0, y: 0, width: 800, height: 800 },
    labels: [],
  });
  const [parseError, setParseError] = useState<string | null>(null);
  const onHighlightPartRef = useRef(onHighlightPart);
  onHighlightPartRef.current = onHighlightPart;

  // Mount sanitized SVG and extract deterministic scene graph after paint.
  useEffect(() => {
    const host = svgHostRef.current;
    if (!host) return;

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

    const resizeObserver = new ResizeObserver(() => measure());
    resizeObserver.observe(host);

    return () => {
      window.cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
    };
  }, [svgMarkup, onSceneReady]);

  const partLabels = useMemo(() => getPartLabelsTopToBottom(scene), [scene]);

  const highlightedLabel = useMemo(() => {
    if (!activeHighlight) return null;
    return (
      scene.labels.find((l) => l.text.toLowerCase() === activeHighlight.toLowerCase()) ?? null
    );
  }, [scene, activeHighlight]);

  // Bind direct clicks on every SVG <text> label so tapping the diagram triggers Gradium voice.
  useEffect(() => {
    const host = svgHostRef.current;
    if (!host) return;
    const textEls = Array.from(host.querySelectorAll('text'));
    const cleanups: Array<() => void> = [];

    textEls.forEach((el) => {
      el.classList.remove('cohost-svg-highlight');
      el.style.cursor = 'pointer';
    });

    for (const label of partLabels) {
      for (const idx of label.textElementIndices) {
        const node = textEls[idx];
        if (!node) continue;
        const handler = () => {
          logFunctionCall('OverlayPreview.svgLabelClick', { label: label.text });
          onHighlightPartRef.current(label);
        };
        node.addEventListener('click', handler);
        cleanups.push(() => node.removeEventListener('click', handler));
      }
    }

    if (highlightedLabel) {
      highlightedLabel.textElementIndices.forEach((idx) => {
        const node = textEls[idx];
        if (node) node.classList.add('cohost-svg-highlight');
      });
    }

    return () => cleanups.forEach((fn) => fn());
  }, [partLabels, highlightedLabel, svgMarkup]);

  return (
    <section aria-label="OBS SVG overlay and Gradium voice" className="flex flex-col gap-3">
      {/* Dark Broadcast Overlay Monitor */}
      <div className="relative overflow-hidden rounded-2xl border border-slate-800 bg-slate-950 text-white">
        {/* Top Broadcast Bar */}
        <div className="flex items-center justify-between gap-2 border-b border-slate-800 bg-slate-900 px-3.5 py-2.5">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <span
              className={`inline-flex shrink-0 items-center gap-1.5 rounded px-2 py-0.5 text-[11px] font-bold uppercase tracking-wider ${
                overlayVisible ? 'bg-red-600 text-white' : 'bg-slate-800 text-slate-300'
              }`}
            >
              <Radio className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span>{overlayVisible ? 'OBS LIVE' : 'STANDBY'}</span>
            </span>
            <span className="truncate text-xs font-bold text-white" title={product.name}>
              {product.name}
            </span>
            <span className="shrink-0 font-mono-tabular text-xs font-bold text-amber-400">
              {product.price}
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              data-testid="scrape-tavily-btn"
              onClick={onScrapeProductSpecs}
              disabled={isScrapingProduct}
              title="Scrape live specs via Tavily"
              className="inline-flex min-h-[32px] items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs font-medium text-slate-100 whitespace-nowrap transition-colors hover:bg-slate-700 disabled:opacity-50 cursor-pointer"
            >
              {isScrapingProduct ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" aria-hidden="true" />
              ) : (
                <Globe className="h-3.5 w-3.5 shrink-0 text-emerald-400" aria-hidden="true" />
              )}
              <span>Tavily specs</span>
            </button>

            <button
              type="button"
              data-testid="toggle-overlay-btn"
              onClick={overlayVisible ? onHideOverlay : onShowOverlay}
              aria-pressed={overlayVisible}
              className={`inline-flex min-h-[32px] items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-bold whitespace-nowrap transition-colors cursor-pointer ${
                overlayVisible
                  ? 'border border-slate-700 bg-slate-800 text-slate-100 hover:bg-slate-700'
                  : 'bg-amber-400 text-slate-950 hover:bg-amber-300'
              }`}
            >
              {overlayVisible ? (
                <>
                  <EyeOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>Hide OBS</span>
                </>
              ) : (
                <>
                  <Eye className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>Push OBS</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Live F13 Tool Progress */}
        {f13ToolProgress?.active && (
          <div
            data-testid="f13-tool-progress"
            className="flex items-center gap-2 border-b border-amber-500/30 bg-amber-500/15 px-3.5 py-2 text-xs text-amber-200"
          >
            <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-amber-400" aria-hidden="true" />
            <Wrench className="h-3.5 w-3.5 shrink-0 text-amber-400" aria-hidden="true" />
            <span className="min-w-0 flex-1 truncate">
              F13 drawing: {f13ToolProgress.prompt}
            </span>
            <span className="font-mono-tabular shrink-0 font-bold text-amber-300">
              {f13ToolProgress.elapsedSec}s
            </span>
          </div>
        )}

        {/* Interactive SVG Canvas */}
        <div
          className="relative flex flex-col items-center justify-center px-4 py-4"
          style={{
            background:
              'radial-gradient(circle at 50% 25%, rgba(30, 41, 59, 0.9) 0%, rgba(2, 6, 23, 1) 78%)',
          }}
        >
          {svgMarkup ? (
            <div className="relative w-full max-w-[360px] overflow-hidden rounded-xl border border-slate-700/80 bg-white p-2 shadow-xl">
              <div className="relative">
                <div ref={svgHostRef} data-testid="overlay-svg-host" />

                {highlightedLabel && (
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 transition-opacity duration-300"
                    style={{
                      background: `radial-gradient(circle at ${highlightedLabel.anchor.x}% ${highlightedLabel.anchor.y}%, transparent 46px, rgba(255,255,255,0.58) 50px)`,
                    }}
                  />
                )}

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
            <div className="flex min-h-[240px] w-full max-w-[360px] flex-col items-center justify-center rounded-xl border border-dashed border-slate-700 bg-slate-900/70 px-6 py-8 text-center">
              <ImageOff className="h-7 w-7 text-slate-400" aria-hidden="true" />
              <p className="mt-2.5 text-sm font-semibold text-white">No F13 SVG yet</p>
              <button
                type="button"
                onClick={onGoToProducts}
                className="mt-3 inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-amber-400 px-3.5 py-1.5 text-xs font-bold text-slate-950 hover:bg-amber-300 cursor-pointer"
              >
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Generate SVG</span>
              </button>
            </div>
          )}

          {/* Live Gradium Voice / OBS Answer Card */}
          {(activeCard?.text || isSpeakingLabel) && (
            <div
              data-testid="overlay-answer-card"
              className="mt-3 w-full rounded-xl border border-slate-700 bg-slate-900/95 px-3.5 py-2.5 text-left"
            >
              <div className="flex items-start justify-between gap-2">
                <p className="text-xs font-medium leading-relaxed text-white sm:text-sm">
                  {activeCard?.text || `Explaining ${activeHighlight} via Gradium…`}
                </p>
                {isSpeakingLabel && (
                  <button
                    type="button"
                    onClick={onStopVoice}
                    aria-label="Stop Gradium voice"
                    className="inline-flex shrink-0 items-center gap-1 rounded-md bg-red-600/90 px-2 py-1 text-[11px] font-semibold text-white hover:bg-red-600 cursor-pointer"
                  >
                    <Square className="h-3 w-3" aria-hidden="true" />
                    <span>Stop</span>
                  </button>
                )}
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
                <span className="inline-flex items-center gap-1 font-semibold text-amber-300">
                  <Volume2 className="h-3 w-3" aria-hidden="true" />
                  <span>{isSpeakingLabel ? 'Gradium speaking' : 'Gradium voice'}</span>
                </span>
                {activeCard?.source && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-semibold text-emerald-400">
                      Tavily · {activeCard.source}
                    </span>
                  </>
                )}
                {askedBy && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>@{askedBy}</span>
                  </>
                )}
                {activeHighlight && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-slate-200">{activeHighlight}</span>
                  </>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Compact Bottom Fact & Source Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 bg-slate-900 px-3.5 py-2 text-[11px] text-slate-400">
          <span className="truncate font-mono-tabular">
            {activeLang.toUpperCase()} · {partLabels.length} labels · {product.facts.length} facts
          </span>
          {product.webSources && product.webSources.length > 0 && (
            <span className="truncate font-semibold text-emerald-400">
              Tavily: {product.webSources.slice(0, 2).join(', ')}
            </span>
          )}
        </div>
      </div>

      {/* Interactive SVG Label Selector (Triggers OBS Ring + Gradium Voice) */}
      <div className="rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Volume2 className="h-4 w-4 text-blue-600 dark:text-blue-400" aria-hidden="true" />
            <h3 className="text-xs font-bold uppercase tracking-wide text-slate-700 dark:text-slate-300">
              Tap label to explain with Gradium
            </h3>
          </div>
          {activeHighlight && (
            <button
              type="button"
              onClick={() => onHighlightPart(null)}
              className="text-xs font-medium text-slate-500 hover:text-slate-900 cursor-pointer dark:text-slate-400 dark:hover:text-white"
            >
              Clear
            </button>
          )}
        </div>

        {partLabels.length > 0 ? (
          <div data-testid="part-chips" className="mt-2.5 flex flex-wrap gap-1.5">
            {partLabels.map((label) => {
              const isSelected =
                activeHighlight !== null &&
                activeHighlight.toLowerCase() === label.text.toLowerCase();
              return (
                <button
                  key={label.id}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => onHighlightPart(label)}
                  className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                    isSelected
                      ? 'border-red-600 bg-red-600 text-white'
                      : 'border-slate-200 bg-slate-50 text-slate-900 hover:border-amber-500 hover:bg-amber-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:hover:border-amber-400'
                  }`}
                >
                  <Crosshair className="h-3 w-3 shrink-0" aria-hidden="true" />
                  <span>{label.text}</span>
                </button>
              );
            })}
          </div>
        ) : (
          <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
            Create or load an F13 SVG to interact with labels.
          </p>
        )}
      </div>
    </section>
  );
}
