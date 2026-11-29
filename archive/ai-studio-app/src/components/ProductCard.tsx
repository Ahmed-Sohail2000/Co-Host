/**
 * Product Editor & F13 Photo Reveal Card (`src/components/ProductCard.tsx`)
 *
 * Feature Overview:
 * Studio catalog editor card supporting:
 * - Editable product name, price (`#F5B544` mono), SKU, stock quantity, category,
 *   buy link, and seller facts (synced to ClickHouse `cohost_products`).
 * - **F13 Photo Reveal (`photo: true`)** enabled by default on every drawing,
 *   with an inline **Drawing ↔ Photo wipe slider** directly inside the card
 *   preview keeping interactive pill labels locked cleanly on top of both the
 *   vector drawing and the aligned 1:1 studio photo.
 * - Optional reference photo uploader (`PNG/JPEG/WebP <= 5 MB`), all 55 official
 *   F13 languages, Drawing Kind selector, Gemini Prompt Curator, 1.2 s stroke
 *   build replay, shimmer + live timer while drawing, local cache picker, and
 *   `"Upload SVG"` offline fallback.
 *
 * Live Show Use Cases:
 * - Pre-generating labelled F13 drawings + 1:1 aligned photos in any language
 *   before going live and previewing the Drawing ↔ Photo wipe directly in Products.
 *
 * Inputs / Outputs:
 * - Receives `product`, `serverBaseUrl`, `cachedDrawings`, `onUpdate`, `onGoLive`.
 *
 * Partners Used:
 * - F13 Espresso (SVG + `photo: true`), Gemini (Prompt Curator), ClickHouse (inventory).
 */

import {
  ArrowUpRight,
  FolderOpen,
  ImagePlus,
  Loader2,
  Play,
  Sparkles,
  Upload,
  Wand2,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { APP_CONFIG } from '../config';
import { logFunctionCall } from '../logger';
import { curateF13PromptClient } from '../services/geminiApiClient';
import { getCachedDrawing } from '../services/localServerClient';
import { drawWithF13CloudOrLocal } from '../services/partnerApiClient';
import { extractSceneGraphFromSvg, getPartLabelsTopToBottom } from '../services/sceneGraphBuilder';
import { sanitizeSvgString, sanitizeSvgToElement } from '../services/svgSanitizer';
import type {
  CacheListItem,
  F13DrawingKind,
  F13LanguageCode,
  Product,
  SceneGraph,
  SupportedLang,
} from '../types/cohost';

interface ProductCardProps {
  product: Product;
  serverBaseUrl: string;
  cachedDrawings: CacheListItem[];
  onUpdate: (updated: Product) => void;
  onGoLive: (productId: string, lang: SupportedLang) => void;
}

/**
 * Clamp floating label pill coordinates inside preview bounds.
 *
 * @param val - Percentage value `0..100`.
 * @param min - Minimum percentage.
 * @param max - Maximum percentage.
 * @returns Clamped percentage.
 */
function clampPct(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

/**
 * Render an editable product card with F13 `photo: true` Drawing ↔ Photo wipe preview.
 *
 * @param props - Product data, server URL, cached drawing list, and callbacks.
 * @returns Product editor `<article>`.
 */
export function ProductCard({
  product,
  serverBaseUrl,
  cachedDrawings,
  onUpdate,
  onGoLive,
}: ProductCardProps) {
  const [selectedLang, setSelectedLang] = useState<F13LanguageCode>('en');
  const [selectedKind, setSelectedKind] = useState<F13DrawingKind>('diagram');
  const [includePhoto, setIncludePhoto] = useState<boolean>(
    APP_CONFIG.f13Espresso.alwaysRequestPhoto
  );
  const [photoBlendPct, setPhotoBlendPct] = useState(0);
  const [promptInput, setPromptInput] = useState(
    product.curatedPrompt || `Clean labelled technical product diagram of ${product.name}`
  );
  const [selectedCacheId, setSelectedCacheId] = useState<string>('');
  const [statusMsg, setStatusMsg] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isDrawing, setIsDrawing] = useState(false);
  const [isCurating, setIsCurating] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [animReplayKey, setAnimReplayKey] = useState(0);
  const [scene, setScene] = useState<SceneGraph | null>(null);
  const svgPreviewRef = useRef<HTMLDivElement | null>(null);

  const currentSvg = product.svgs[selectedLang] || '';
  const availableLangs = Object.keys(product.svgs);
  const hasAlignedPhoto = Boolean(product.generatedPhotoDataUrl);

  // Mount sanitized SVG preview safely via DOMParser (never innerHTML) and extract labels.
  useEffect(() => {
    const host = svgPreviewRef.current;
    if (!host) return;
    host.replaceChildren();
    if (!currentSvg) {
      setScene(null);
      return;
    }
    try {
      const el = sanitizeSvgToElement(currentSvg);
      el.setAttribute('class', 'block h-full w-full object-contain');
      if (animReplayKey > 0) {
        el.classList.add('cohost-svg-animate-build');
      }
      host.appendChild(el);
      const id = window.requestAnimationFrame(() => {
        const extracted = extractSceneGraphFromSvg(el);
        setScene(extracted);
        if (extracted.labels.some((l) => !l.isTitle && !l.isNumber)) {
          el.querySelectorAll('text').forEach((t) => {
            t.style.opacity = '0';
          });
        }
      });
      return () => window.cancelAnimationFrame(id);
    } catch {
      setScene(null);
    }
  }, [currentSvg, animReplayKey]);

  const partLabels = useMemo(() => (scene ? getPartLabelsTopToBottom(scene) : []), [scene]);

  const handlePhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    logFunctionCall('ProductCard.handlePhotoUpload', {
      productId: product.id,
      fileType: file.type,
      fileSize: file.size,
    });
    setErrorMsg(null);
    if (!APP_CONFIG.security.allowedImageMimeTypes.includes(file.type)) {
      setErrorMsg('Please choose a PNG, JPEG, or WebP photo.');
      return;
    }
    if (file.size > APP_CONFIG.security.maxPhotoBytes) {
      setErrorMsg('Photo must be 5 MB or smaller.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        onUpdate({ ...product, photoDataUrl: reader.result });
        setStatusMsg('Reference photo loaded. Curate with Gemini or click Make F13 SVG.');
      }
    };
    reader.readAsDataURL(file);
  };

  const handleCurateWithGemini = async () => {
    logFunctionCall('ProductCard.handleCurateWithGemini', {
      productId: product.id,
      lang: selectedLang,
      kind: selectedKind,
    });
    setErrorMsg(null);
    setIsCurating(true);
    setStatusMsg('Gemini curating optimal F13 vector prompt…');
    try {
      const curated = await curateF13PromptClient({
        productName: product.name,
        idea: promptInput,
        facts: product.facts,
        language: selectedLang,
        kind: selectedKind,
        photo: includePhoto,
        imageDataUrl: product.photoDataUrl,
      });
      setPromptInput(curated.prompt);
      setSelectedKind(curated.kind);
      onUpdate({ ...product, curatedPrompt: curated.prompt });
      setStatusMsg(
        `Curated (${curated.suggestedLabels.length} target labels): ${curated.rationale}`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gemini prompt curation failed.');
      setStatusMsg('');
    } finally {
      setIsCurating(false);
    }
  };

  const handleMakeOverlay = async () => {
    logFunctionCall('ProductCard.handleMakeOverlay', {
      productId: product.id,
      lang: selectedLang,
      kind: selectedKind,
      hasPhoto: Boolean(product.photoDataUrl),
      includePhoto,
    });
    setErrorMsg(null);

    const requestText =
      promptInput.trim() || `Clean labelled technical product diagram of ${product.name}`;

    setIsDrawing(true);
    setElapsedSec(0);
    setStatusMsg(
      product.photoDataUrl
        ? `Drawing photo + SVG with F13 Espresso (${selectedLang})…`
        : `Drawing labelled SVG + photo with F13 Espresso (${selectedLang})…`
    );
    onUpdate({ ...product, drawStatus: 'drawing', curatedPrompt: requestText });

    try {
      const result = await drawWithF13CloudOrLocal(
        serverBaseUrl,
        {
          request: requestText,
          labels: true,
          language: selectedLang,
          kind: selectedKind,
          photo: includePhoto,
          imageDataUrl: product.photoDataUrl,
        },
        (sec) => setElapsedSec(sec)
      );
      onUpdate({
        ...product,
        svgId: result.cacheId ?? product.svgId,
        drawStatus: 'ready',
        curatedPrompt: requestText,
        generatedPhotoDataUrl: result.photoDataUrl ?? product.generatedPhotoDataUrl,
        svgs: {
          ...product.svgs,
          [selectedLang]: result.svg,
        },
      });
      setAnimReplayKey((k) => k + 1);
      setStatusMsg(
        `F13 ready in ${result.seconds}s (${selectedLang.toUpperCase()}${
          result.photoDataUrl ? ' + 1:1 photo' : ''
        }).`
      );
    } catch (err) {
      onUpdate({ ...product, drawStatus: 'failed' });
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Could not reach F13 Espresso Cloud or local :8013 relay.'
      );
      setStatusMsg('');
    } finally {
      setIsDrawing(false);
    }
  };

  const handleUseCached = async () => {
    if (!selectedCacheId) {
      setErrorMsg('Choose a saved drawing from the dropdown first.');
      return;
    }
    logFunctionCall('ProductCard.handleUseCached', {
      productId: product.id,
      cacheId: selectedCacheId,
      lang: selectedLang,
    });
    setErrorMsg(null);
    setStatusMsg('Loading saved drawing from local cache…');
    try {
      const fetched = await getCachedDrawing(serverBaseUrl, selectedCacheId);
      onUpdate({
        ...product,
        svgId: selectedCacheId,
        drawStatus: 'ready',
        svgs: {
          ...product.svgs,
          [selectedLang]: fetched.svg,
        },
      });
      setAnimReplayKey((k) => k + 1);
      setStatusMsg(
        `Attached saved drawing (${fetched.meta.request || selectedCacheId}) to ${selectedLang.toUpperCase()}.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to load cached drawing.');
      setStatusMsg('');
    }
  };

  const handleUploadSvgFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    logFunctionCall('ProductCard.handleUploadSvgFile', {
      productId: product.id,
      fileName: file.name,
      lang: selectedLang,
    });
    setErrorMsg(null);
    try {
      const text = await file.text();
      const safeSvg = sanitizeSvgString(text);
      onUpdate({
        ...product,
        drawStatus: 'ready',
        svgs: {
          ...product.svgs,
          [selectedLang]: safeSvg,
        },
      });
      setAnimReplayKey((k) => k + 1);
      setStatusMsg(`Loaded ${file.name} into ${selectedLang.toUpperCase()}.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Invalid SVG file.');
    }
  };

  const liveLang: SupportedLang = (
    APP_CONFIG.languages.some((l) => l.code === selectedLang) ? selectedLang : 'en'
  ) as SupportedLang;

  return (
    <article
      data-testid={`product-editor-card-${product.id}`}
      className="cohost-panel flex flex-col gap-4 p-5"
    >
      {/* Product Identity & Pin Live */}
      <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[#E4E7EC] pb-3 dark:border-[#232836]">
        <div className="grid flex-1 grid-cols-1 gap-2 sm:grid-cols-3">
          <div className="sm:col-span-2">
            <label
              htmlFor={`prod-name-${product.id}`}
              className="block text-[11px] font-medium text-[#5B6474] dark:text-[#8A91A3]"
            >
              Product name
            </label>
            <input
              id={`prod-name-${product.id}`}
              type="text"
              value={product.name}
              onChange={(e) => onUpdate({ ...product, name: e.target.value })}
              className="mt-1 h-9 w-full rounded-[10px] border border-[#E4E7EC] bg-[#F6F7F9] px-2.5 text-[14px] font-semibold text-[#0F1218] dark:border-[#232836] dark:bg-[#0B0D12] dark:text-[#E8EAF0]"
            />
          </div>
          <div>
            <label
              htmlFor={`prod-price-${product.id}`}
              className="block text-[11px] font-medium text-[#5B6474] dark:text-[#8A91A3]"
            >
              Price
            </label>
            <input
              id={`prod-price-${product.id}`}
              type="text"
              value={product.price}
              onChange={(e) => onUpdate({ ...product, price: e.target.value })}
              className="font-mono-tabular mt-1 h-9 w-full rounded-[10px] border border-[#E4E7EC] bg-[#F6F7F9] px-2.5 text-[14px] font-semibold text-[#F5B544] dark:border-[#232836] dark:bg-[#0B0D12]"
            />
          </div>
        </div>

        <button
          type="button"
          onClick={() => onGoLive(product.id, liveLang)}
          className="inline-flex h-9 items-center gap-1 rounded-[10px] border border-[#14B8A6]/45 bg-[#14B8A6]/12 px-3 text-[12px] font-semibold text-[#14B8A6] whitespace-nowrap hover:bg-[#14B8A6]/20 cursor-pointer"
        >
          <span>Pin Live</span>
          <ArrowUpRight className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
        </button>
      </div>

      {/* ClickHouse Inventory Metadata: SKU, Stock, Category */}
      <div className="grid grid-cols-3 gap-2">
        <div>
          <label
            htmlFor={`prod-sku-${product.id}`}
            className="block text-[10px] font-medium text-[#5B6474] dark:text-[#8A91A3]"
          >
            SKU
          </label>
          <input
            id={`prod-sku-${product.id}`}
            type="text"
            value={product.sku ?? `SKU-${product.id.toUpperCase()}`}
            onChange={(e) => onUpdate({ ...product, sku: e.target.value })}
            className="font-mono-tabular mt-0.5 h-8 w-full rounded-[8px] border border-[#E4E7EC] bg-[#F6F7F9] px-2 text-[11px] text-[#0F1218] dark:border-[#232836] dark:bg-[#0B0D12] dark:text-[#E8EAF0]"
          />
        </div>
        <div>
          <label
            htmlFor={`prod-stock-${product.id}`}
            className="block text-[10px] font-medium text-[#5B6474] dark:text-[#8A91A3]"
          >
            Stock
          </label>
          <input
            id={`prod-stock-${product.id}`}
            type="number"
            min={0}
            value={product.stockQty ?? 12}
            onChange={(e) => onUpdate({ ...product, stockQty: Math.max(0, Number(e.target.value) || 0) })}
            className="font-mono-tabular mt-0.5 h-8 w-full rounded-[8px] border border-[#E4E7EC] bg-[#F6F7F9] px-2 text-[11px] text-[#0F1218] dark:border-[#232836] dark:bg-[#0B0D12] dark:text-[#E8EAF0]"
          />
        </div>
        <div>
          <label
            htmlFor={`prod-cat-${product.id}`}
            className="block text-[10px] font-medium text-[#5B6474] dark:text-[#8A91A3]"
          >
            Category
          </label>
          <input
            id={`prod-cat-${product.id}`}
            type="text"
            value={product.category ?? 'Live Drop'}
            onChange={(e) => onUpdate({ ...product, category: e.target.value })}
            className="mt-0.5 h-8 w-full rounded-[8px] border border-[#E4E7EC] bg-[#F6F7F9] px-2 text-[11px] text-[#0F1218] dark:border-[#232836] dark:bg-[#0B0D12] dark:text-[#E8EAF0]"
          />
        </div>
      </div>

      {/* Reference Photo + F13 Drawing ↔ Photo Reveal Interactive Preview */}
      <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-[116px_minmax(0,1fr)]">
        {/* Optional Reference Photo */}
        <div className="flex min-w-0 flex-col gap-1.5">
          <span className="text-[11px] font-medium text-[#5B6474] dark:text-[#8A91A3]">
            Reference photo
          </span>
          <div className="relative flex aspect-square items-center justify-center overflow-hidden rounded-[12px] border border-[#E4E7EC] bg-[#F6F7F9] dark:border-[#232836] dark:bg-[#0B0D12]">
            {product.photoDataUrl ? (
              <img
                src={product.photoDataUrl}
                alt={`${product.name} reference`}
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover"
              />
            ) : (
              <span className="px-2 text-center text-[11px] text-[#5B6474] dark:text-[#8A91A3]">
                Optional input
              </span>
            )}
          </div>
          <label className="inline-flex h-8 cursor-pointer items-center justify-center gap-1 rounded-[10px] border border-[#E4E7EC] bg-white px-2 text-[11px] font-medium text-[#0F1218] hover:border-[#14B8A6] dark:border-[#232836] dark:bg-[#181C25] dark:text-[#E8EAF0]">
            <ImagePlus className="h-3.5 w-3.5 shrink-0 text-[#14B8A6]" strokeWidth={1.75} aria-hidden="true" />
            <span>Upload photo</span>
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={handlePhotoUpload}
              className="sr-only"
            />
          </label>
        </div>

        {/* F13 Drawing <-> Photo Reveal Preview with Labels Locked on Top */}
        <div className="flex min-w-0 flex-col gap-1.5">
          <div className="flex items-center justify-between text-[11px] text-[#5B6474] dark:text-[#8A91A3]">
            <span className="font-medium">
              F13 Preview ({selectedLang.toUpperCase()})
            </span>
            {currentSvg && (
              <button
                type="button"
                aria-label="Replay animated SVG build"
                onClick={() => setAnimReplayKey((k) => k + 1)}
                className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-[#14B8A6] hover:underline cursor-pointer"
              >
                <Play className="h-2.5 w-2.5 fill-current" aria-hidden="true" />
                <span>Build</span>
              </button>
            )}
          </div>

          <div className="relative aspect-square w-full overflow-hidden rounded-[12px] border border-[#E4E7EC] bg-white dark:border-[#232836] dark:bg-[#0B0D12]">
            {isDrawing ? (
              <div className="cohost-shimmer flex h-full w-full flex-col items-center justify-center gap-1.5 p-3 text-center">
                <Loader2 className="h-5 w-5 animate-spin text-[#14B8A6]" aria-hidden="true" />
                <span className="font-mono-tabular text-[11px] font-medium text-[#0F1218] dark:text-[#E8EAF0]">
                  F13 drawing… {elapsedSec}s
                </span>
              </div>
            ) : currentSvg ? (
              <>
                <div ref={svgPreviewRef} className="absolute inset-0 h-full w-full p-2" />
                {hasAlignedPhoto && product.generatedPhotoDataUrl && (
                  <div
                    data-testid={`product-card-photo-layer-${product.id}`}
                    style={{
                      clipPath: `inset(0 ${100 - photoBlendPct}% 0 0)`,
                      transition: 'clip-path 100ms ease-out',
                    }}
                    className="pointer-events-none absolute inset-0 z-10 h-full w-full"
                  >
                    <img
                      src={product.generatedPhotoDataUrl}
                      alt={`${product.name} F13 aligned photo`}
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover"
                    />
                  </div>
                )}
                {hasAlignedPhoto && photoBlendPct > 0 && photoBlendPct < 100 && (
                  <div
                    aria-hidden="true"
                    style={{ left: `${photoBlendPct}%` }}
                    className="pointer-events-none absolute inset-y-0 z-20 w-[2px] -translate-x-1/2 bg-[#14B8A6]"
                  />
                )}
                {/* Labels Locked on Top of Drawing + Photo */}
                {partLabels.length > 0 && (
                  <div className="pointer-events-none absolute inset-0 z-20">
                    <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="h-full w-full" aria-hidden="true">
                      {partLabels.map((lbl) => (
                        <g key={lbl.id}>
                          <line
                            x1={clampPct(lbl.bbox.x + lbl.bbox.w / 2, 18, 82)}
                            y1={clampPct(lbl.bbox.y + lbl.bbox.h / 2, 12, 88)}
                            x2={lbl.anchor.x}
                            y2={lbl.anchor.y}
                            stroke="#14B8A6"
                            strokeWidth="0.55"
                          />
                          <circle cx={lbl.anchor.x} cy={lbl.anchor.y} r="1.2" fill="#14B8A6" />
                        </g>
                      ))}
                    </svg>
                    {partLabels.map((lbl) => {
                      const rawX = lbl.bbox.x + lbl.bbox.w / 2;
                      const labelY = clampPct(lbl.bbox.y + lbl.bbox.h / 2, 12, 88);
                      const isLeft = rawX < 34;
                      const isRight = rawX > 66;
                      const posStyle = isLeft
                        ? { left: '3%', top: `${labelY}%` }
                        : isRight
                          ? { right: '3%', top: `${labelY}%` }
                          : { left: `${clampPct(rawX, 34, 66)}%`, top: `${labelY}%` };
                      const translateCls =
                        isLeft || isRight ? '-translate-y-1/2' : '-translate-x-1/2 -translate-y-1/2';
                      return (
                        <span
                          key={lbl.id}
                          style={posStyle}
                          className={`absolute ${translateCls} max-w-[48%] truncate rounded-full border border-white/15 bg-[#0B0D12]/90 px-1.5 py-0.5 text-[10px] font-semibold text-[#E8EAF0]`}
                        >
                          {lbl.text}
                        </span>
                      );
                    })}
                  </div>
                )}
              </>
            ) : (
              <div className="flex h-full w-full items-center justify-center px-3 text-center text-[11px] text-[#5B6474] dark:text-[#8A91A3]">
                No SVG ({selectedLang.toUpperCase()}) · {availableLangs.length} saved
              </div>
            )}
          </div>

          {/* Drawing <-> Photo Reveal Slider + Upload SVG */}
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <div className="flex min-w-0 flex-1 items-center gap-1.5 rounded-[10px] border border-[#E4E7EC] bg-[#F6F7F9] px-2 py-1 dark:border-[#232836] dark:bg-[#0B0D12]">
              <span className="shrink-0 text-[10px] text-[#5B6474] dark:text-[#8A91A3]">Draw</span>
              <input
                type="range"
                min={0}
                max={100}
                step={5}
                data-testid={`product-photo-slider-${product.id}`}
                aria-label={`Drawing to Photo reveal for ${product.name}`}
                disabled={!hasAlignedPhoto}
                value={hasAlignedPhoto ? photoBlendPct : 0}
                onChange={(e) => setPhotoBlendPct(Number(e.target.value))}
                className="h-1.5 min-w-0 flex-1 accent-[#14B8A6] disabled:opacity-35 cursor-pointer"
              />
              <span className="shrink-0 text-[10px] text-[#5B6474] dark:text-[#8A91A3]">Photo</span>
            </div>

            <label className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1 rounded-[10px] border border-[#E4E7EC] bg-white px-2 text-[11px] font-medium text-[#0F1218] hover:border-[#14B8A6] dark:border-[#232836] dark:bg-[#181C25] dark:text-[#E8EAF0]">
              <Upload className="h-3.5 w-3.5 shrink-0 text-[#14B8A6]" strokeWidth={1.75} aria-hidden="true" />
              <span>SVG</span>
              <input
                type="file"
                accept=".svg,image/svg+xml"
                onChange={handleUploadSvgFile}
                className="sr-only"
              />
            </label>
          </div>
        </div>
      </div>

      {/* F13 Espresso Studio Controls */}
      <div className="space-y-2.5 border-t border-[#E4E7EC] pt-3 dark:border-[#232836]">
        <div>
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor={`prod-prompt-${product.id}`}
              className="text-[11px] font-medium text-[#5B6474] dark:text-[#8A91A3]"
            >
              F13 prompt (labels + photo:true)
            </label>
            <button
              type="button"
              data-testid={`curate-prompt-btn-${product.id}`}
              disabled={isCurating}
              onClick={() => void handleCurateWithGemini()}
              className="inline-flex items-center gap-1 rounded-[8px] border border-[#14B8A6]/40 bg-[#14B8A6]/12 px-2 py-0.5 text-[11px] font-semibold text-[#14B8A6] hover:bg-[#14B8A6]/20 disabled:opacity-50 cursor-pointer"
            >
              {isCurating ? (
                <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
              ) : (
                <Wand2 className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
              )}
              <span>Curate with Gemini</span>
            </button>
          </div>
          <textarea
            id={`prod-prompt-${product.id}`}
            rows={2}
            value={promptInput}
            onChange={(e) => setPromptInput(e.target.value)}
            placeholder="Describe the labelled vector diagram for F13 Espresso…"
            className="mt-1 w-full rounded-[10px] border border-[#E4E7EC] bg-[#F6F7F9] px-2.5 py-1.5 text-[12px] text-[#0F1218] dark:border-[#232836] dark:bg-[#0B0D12] dark:text-[#E8EAF0]"
          />
        </div>

        <div className="grid grid-cols-2 gap-2">
          <select
            id={`prod-lang-${product.id}`}
            aria-label="F13 label language"
            data-testid={`f13-lang-select-${product.id}`}
            value={selectedLang}
            onChange={(e) => setSelectedLang(e.target.value as F13LanguageCode)}
            className="h-9 w-full rounded-[10px] border border-[#E4E7EC] bg-[#F6F7F9] px-2.5 text-[12px] text-[#0F1218] dark:border-[#232836] dark:bg-[#0B0D12] dark:text-[#E8EAF0]"
          >
            {APP_CONFIG.f13Languages.map((lang) => (
              <option key={lang.code} value={lang.code}>
                {lang.code} · {lang.label}
              </option>
            ))}
          </select>

          <select
            id={`prod-kind-${product.id}`}
            aria-label="F13 drawing kind"
            value={selectedKind}
            onChange={(e) => setSelectedKind(e.target.value as F13DrawingKind)}
            className="h-9 w-full rounded-[10px] border border-[#E4E7EC] bg-[#F6F7F9] px-2.5 text-[12px] text-[#0F1218] dark:border-[#232836] dark:bg-[#0B0D12] dark:text-[#E8EAF0]"
          >
            <option value="diagram">Diagram (labelled)</option>
            <option value="drawing">Drawing</option>
            <option value="chart">Chart</option>
            <option value="map">Map</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] font-medium text-[#5B6474] dark:text-[#8A91A3]">
            <input
              type="checkbox"
              checked={includePhoto}
              onChange={(e) => setIncludePhoto(e.target.checked)}
              className="h-3.5 w-3.5 rounded accent-[#14B8A6]"
            />
            <span>1:1 Photo Reveal (`photo: true`)</span>
          </label>

          <button
            type="button"
            data-testid={`make-f13-svg-btn-${product.id}`}
            onClick={() => void handleMakeOverlay()}
            disabled={isDrawing}
            className="inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-[10px] bg-[#14B8A6] px-3 text-[12px] font-semibold text-[#0B0D12] whitespace-nowrap hover:bg-[#0D9488] disabled:opacity-55 cursor-pointer"
          >
            {isDrawing ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" aria-hidden="true" />
                <span className="font-mono-tabular">Drawing… {elapsedSec}s</span>
              </>
            ) : (
              <>
                <Sparkles className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <span>Make F13 SVG + Photo</span>
              </>
            )}
          </button>
        </div>

        {cachedDrawings.length > 0 && (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_auto]">
            <select
              id={`prod-cache-${product.id}`}
              aria-label="Saved F13 drawings"
              value={selectedCacheId}
              onChange={(e) => setSelectedCacheId(e.target.value)}
              className="h-8 min-w-0 w-full rounded-[10px] border border-[#E4E7EC] bg-[#F6F7F9] px-2.5 text-[11px] text-[#0F1218] dark:border-[#232836] dark:bg-[#0B0D12] dark:text-[#E8EAF0]"
            >
              <option value="">Saved local F13 cache…</option>
              {cachedDrawings.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.request || '(photo)'} · {(item.language || 'en').toUpperCase()}
                  {item.seconds ? ` · ${item.seconds}s` : ''}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={handleUseCached}
              disabled={!selectedCacheId}
              className="inline-flex h-8 items-center justify-center gap-1 rounded-[10px] border border-[#E4E7EC] bg-white px-3 text-[11px] font-medium text-[#0F1218] hover:border-[#14B8A6] disabled:opacity-40 dark:border-[#232836] dark:bg-[#181C25] dark:text-[#E8EAF0] cursor-pointer"
            >
              <FolderOpen className="h-3.5 w-3.5 shrink-0 text-[#14B8A6]" aria-hidden="true" />
              <span>Attach</span>
            </button>
          </div>
        )}

        {statusMsg && <p className="text-[11px] font-medium text-[#14B8A6]">{statusMsg}</p>}
        {errorMsg && (
          <p role="alert" className="text-[11px] font-medium text-[#EF4444]">
            {errorMsg}
          </p>
        )}
      </div>

      {/* Buy link + Seller Facts */}
      <div className="space-y-2 border-t border-[#E4E7EC] pt-3 dark:border-[#232836]">
        <div>
          <label
            htmlFor={`prod-buy-${product.id}`}
            className="block text-[11px] font-medium text-[#5B6474] dark:text-[#8A91A3]"
          >
            Plain-text buy link
          </label>
          <input
            id={`prod-buy-${product.id}`}
            type="text"
            value={product.buyLink}
            onChange={(e) => onUpdate({ ...product, buyLink: e.target.value })}
            placeholder="shop.example/product"
            className="font-mono-tabular mt-1 h-8 w-full rounded-[10px] border border-[#E4E7EC] bg-[#F6F7F9] px-2.5 text-[11px] text-[#0F1218] dark:border-[#232836] dark:bg-[#0B0D12] dark:text-[#E8EAF0]"
          />
        </div>

        <div>
          <div className="flex items-center justify-between">
            <label
              htmlFor={`prod-facts-${product.id}`}
              className="text-[11px] font-medium text-[#5B6474] dark:text-[#8A91A3]"
            >
              Seller facts (one per line)
            </label>
            <span className="font-mono-tabular text-[11px] text-[#5B6474] dark:text-[#8A91A3]">
              {product.facts.length} facts
            </span>
          </div>
          <textarea
            id={`prod-facts-${product.id}`}
            rows={3}
            value={product.facts.join('\n')}
            onChange={(e) =>
              onUpdate({
                ...product,
                facts: e.target.value
                  .split('\n')
                  .map((line) => line.trim())
                  .filter(Boolean),
              })
            }
            className="mt-1 w-full rounded-[10px] border border-[#E4E7EC] bg-[#F6F7F9] px-2.5 py-2 text-[12px] leading-relaxed text-[#0F1218] dark:border-[#232836] dark:bg-[#0B0D12] dark:text-[#E8EAF0]"
          />
        </div>
      </div>
    </article>
  );
}
