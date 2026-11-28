/**
 * Product Configuration & F13 Espresso Studio Card for Co-Host
 *
 * Feature Overview:
 * Daylight/Dark product catalog card managing:
 * - Editable product name, price, SKU, stock quantity, category, buy link,
 *   and seller facts (synced to ClickHouse `cohost_products`).
 * - Optional reference photo uploader (PNG/JPEG/WebP <= 5 MB) — supports BOTH
 *   text-only F13 generation AND photo-conditioned F13 generation.
 * - **All 55 official F13 Espresso languages** (`APP_CONFIG.f13Languages`).
 * - **Drawing Kind** selector (`diagram`, `drawing`, `chart`, `map`) and
 *   `photo: true` toggle for 1:1 aligned Photo ↔ Vector cross-fade on Stage.
 * - **Frontier Gemini Prompt Curator** (`Curate with Gemini`) transforming
 *   seller facts and/or reference photo into an optimal label-rich F13 prompt.
 * - Animated SVG thumbnail build replay (`Play` button) + saved F13 cache
 *   picker + local SVG upload fallback.
 *
 * Use Cases:
 * - Crafting multi-language F13 drawings with crisp text labels from text or photo.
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
import { useEffect, useRef, useState } from 'react';
import { APP_CONFIG } from '../config/appConfig';
import { curateF13PromptClient } from '../services/geminiApiClient';
import { getCachedDrawing } from '../services/localServerClient';
import { drawWithF13CloudOrLocal } from '../services/partnerApiClient';
import { sanitizeSvgString, sanitizeSvgToElement } from '../services/svgSanitizer';
import type {
  CacheListItem,
  F13DrawingKind,
  F13LanguageCode,
  Product,
  SupportedLang,
} from '../types/cohost';
import { logFunctionCall } from '../utils/logger';

interface ProductCardProps {
  product: Product;
  serverBaseUrl: string;
  cachedDrawings: CacheListItem[];
  onUpdate: (updated: Product) => void;
  onGoLive: (productId: string, lang: SupportedLang) => void;
}

/**
 * Render an editable Daylight/Dark product card with full F13 Espresso controls.
 *
 * @param props - Product data, server URL, cached drawing list, and callbacks.
 * @returns Product card article element.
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
  const [includePhoto, setIncludePhoto] = useState(false);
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
  const svgPreviewRef = useRef<HTMLDivElement | null>(null);

  const currentSvg = product.svgs[selectedLang] || '';
  const availableLangs = Object.keys(product.svgs);

  // Mount sanitized SVG preview safely via DOM API (never innerHTML) with animated replay.
  useEffect(() => {
    const host = svgPreviewRef.current;
    if (!host) return;
    host.replaceChildren();
    if (!currentSvg) return;
    try {
      const el = sanitizeSvgToElement(currentSvg);
      el.setAttribute('class', 'block h-full w-full object-contain');
      if (animReplayKey > 0) {
        el.classList.add('cohost-svg-animate-build');
      }
      host.appendChild(el);
    } catch {
      // Ignore malformed stored SVG.
    }
  }, [currentSvg, animReplayKey]);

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
        `Gemini curated prompt (${curated.suggestedLabels.length} target labels): ${curated.rationale}`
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
        ? `Sending photo + prompt to F13 Espresso (${selectedLang})…`
        : `Generating text-to-SVG with F13 Espresso (${selectedLang})…`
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
        `F13 SVG ready in ${result.seconds}s (${selectedLang.toUpperCase()}${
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
    <article className="cohost-glass cohost-card-lift flex flex-col gap-3.5 p-5">
      {/* Product identity & Go Live */}
      <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-200/90 pb-3 dark:border-white/10">
        <div className="grid flex-1 grid-cols-1 gap-2 sm:grid-cols-3">
          <div className="sm:col-span-2">
            <label
              htmlFor={`prod-name-${product.id}`}
              className="block text-[11px] font-medium text-slate-500 dark:text-slate-400"
            >
              Product name
            </label>
            <input
              id={`prod-name-${product.id}`}
              type="text"
              value={product.name}
              onChange={(e) => onUpdate({ ...product, name: e.target.value })}
              className="mt-1 min-h-[36px] w-full rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-sm font-semibold text-slate-900 dark:border-white/12 dark:bg-black/40 dark:text-white"
            />
          </div>
          <div>
            <label
              htmlFor={`prod-price-${product.id}`}
              className="block text-[11px] font-medium text-slate-500 dark:text-slate-400"
            >
              Price
            </label>
            <input
              id={`prod-price-${product.id}`}
              type="text"
              value={product.price}
              onChange={(e) => onUpdate({ ...product, price: e.target.value })}
              className="font-mono-tabular mt-1 min-h-[36px] w-full rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-sm font-semibold text-teal-700 dark:border-white/12 dark:bg-black/40 dark:text-[#19E3C4]"
            />
          </div>
        </div>

        <button
          type="button"
          onClick={() => onGoLive(product.id, liveLang)}
          className="inline-flex min-h-[36px] items-center gap-1 rounded-xl border border-teal-500/35 bg-teal-50 px-3 py-1.5 text-xs font-semibold text-teal-800 whitespace-nowrap transition-colors hover:bg-teal-100 dark:border-[#19E3C4]/35 dark:bg-[#19E3C4]/10 dark:text-[#19E3C4] dark:hover:bg-[#19E3C4]/20 cursor-pointer"
        >
          <span>Pin Live</span>
          <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>

      {/* ClickHouse Inventory Metadata: SKU, Stock, Category */}
      <div className="grid grid-cols-3 gap-2">
        <div>
          <label
            htmlFor={`prod-sku-${product.id}`}
            className="block text-[10px] font-medium text-slate-500 dark:text-slate-400"
          >
            SKU
          </label>
          <input
            id={`prod-sku-${product.id}`}
            type="text"
            value={product.sku ?? `SKU-${product.id.toUpperCase()}`}
            onChange={(e) => onUpdate({ ...product, sku: e.target.value })}
            className="font-mono-tabular mt-0.5 min-h-[32px] w-full rounded-lg border border-slate-200 bg-slate-50 px-2 text-[11px] text-slate-800 dark:border-white/10 dark:bg-black/35 dark:text-slate-200"
          />
        </div>
        <div>
          <label
            htmlFor={`prod-stock-${product.id}`}
            className="block text-[10px] font-medium text-slate-500 dark:text-slate-400"
          >
            Stock
          </label>
          <input
            id={`prod-stock-${product.id}`}
            type="number"
            min={0}
            value={product.stockQty ?? 12}
            onChange={(e) => onUpdate({ ...product, stockQty: Math.max(0, Number(e.target.value) || 0) })}
            className="font-mono-tabular mt-0.5 min-h-[32px] w-full rounded-lg border border-slate-200 bg-slate-50 px-2 text-[11px] text-slate-800 dark:border-white/10 dark:bg-black/35 dark:text-slate-200"
          />
        </div>
        <div>
          <label
            htmlFor={`prod-cat-${product.id}`}
            className="block text-[10px] font-medium text-slate-500 dark:text-slate-400"
          >
            Category
          </label>
          <input
            id={`prod-cat-${product.id}`}
            type="text"
            value={product.category ?? 'Live Drop'}
            onChange={(e) => onUpdate({ ...product, category: e.target.value })}
            className="mt-0.5 min-h-[32px] w-full rounded-lg border border-slate-200 bg-slate-50 px-2 text-[11px] text-slate-800 dark:border-white/10 dark:bg-black/35 dark:text-slate-200"
          />
        </div>
      </div>

      {/* Photo & F13 drawing thumbnails */}
      <div className="grid grid-cols-2 gap-3">
        <div className="flex flex-col gap-1.5">
          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Reference photo (optional)
          </span>
          <div className="relative flex aspect-square items-center justify-center overflow-hidden rounded-xl border border-slate-200 bg-slate-100 dark:border-white/10 dark:bg-black/40">
            {product.photoDataUrl ? (
              <img
                src={product.photoDataUrl}
                alt={`${product.name} reference`}
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover"
              />
            ) : (
              <span className="px-3 text-center text-[11px] text-slate-500">
                Text-only or upload photo
              </span>
            )}
          </div>
          <label className="inline-flex min-h-[34px] cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-white/12 dark:bg-white/5 dark:text-slate-200 dark:hover:bg-white/10">
            <ImagePlus className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Upload photo</span>
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={handlePhotoUpload}
              className="sr-only"
            />
          </label>
        </div>

        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
            <span className="font-medium">F13 SVG ({selectedLang.toUpperCase()})</span>
            {currentSvg && (
              <button
                type="button"
                aria-label="Replay animated SVG build"
                title="Replay animated stroke build"
                onClick={() => setAnimReplayKey((k) => k + 1)}
                className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-teal-700 hover:underline dark:text-[#19E3C4] cursor-pointer"
              >
                <Play className="h-2.5 w-2.5 fill-current" aria-hidden="true" />
                <span>Build</span>
              </button>
            )}
          </div>
          <div className="flex aspect-square items-center justify-center overflow-hidden rounded-xl border border-slate-200 bg-white p-2 dark:border-white/10">
            {currentSvg ? (
              <div ref={svgPreviewRef} className="h-full w-full" />
            ) : (
              <span className="px-3 text-center text-[11px] text-slate-500">
                No SVG ({selectedLang.toUpperCase()}) · {availableLangs.length} saved
              </span>
            )}
          </div>
          <label className="inline-flex min-h-[34px] cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-white/12 dark:bg-white/5 dark:text-slate-200 dark:hover:bg-white/10">
            <Upload className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Upload SVG</span>
            <input
              type="file"
              accept=".svg,image/svg+xml"
              onChange={handleUploadSvgFile}
              className="sr-only"
            />
          </label>
        </div>
      </div>

      {/* F13 Espresso Studio: Gemini Prompt Curator + 55 Languages + Kind + Photo Toggle */}
      <div className="space-y-2.5 border-t border-slate-200/90 pt-3 dark:border-white/10">
        <div>
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor={`prod-prompt-${product.id}`}
              className="text-[11px] font-medium text-slate-500 dark:text-slate-400"
            >
              F13 Espresso prompt (text or photo + text)
            </label>
            <button
              type="button"
              data-testid={`curate-prompt-btn-${product.id}`}
              disabled={isCurating}
              onClick={() => void handleCurateWithGemini()}
              className="inline-flex items-center gap-1 rounded-lg bg-teal-500/12 px-2 py-0.5 text-[11px] font-semibold text-teal-800 hover:bg-teal-500/20 disabled:opacity-50 dark:bg-[#19E3C4]/15 dark:text-[#19E3C4] cursor-pointer"
            >
              {isCurating ? (
                <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
              ) : (
                <Wand2 className="h-3 w-3" aria-hidden="true" />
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
            className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 dark:border-white/12 dark:bg-black/40 dark:text-slate-100"
          />
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div>
            <label htmlFor={`prod-lang-${product.id}`} className="sr-only">
              F13 label language (55 languages)
            </label>
            <select
              id={`prod-lang-${product.id}`}
              data-testid={`f13-lang-select-${product.id}`}
              value={selectedLang}
              onChange={(e) => setSelectedLang(e.target.value as F13LanguageCode)}
              className="min-h-[36px] w-full rounded-xl border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-800 dark:border-white/12 dark:bg-black/50 dark:text-slate-100"
            >
              {APP_CONFIG.f13Languages.map((lang) => (
                <option key={lang.code} value={lang.code}>
                  {lang.code} · {lang.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor={`prod-kind-${product.id}`} className="sr-only">
              F13 drawing kind
            </label>
            <select
              id={`prod-kind-${product.id}`}
              value={selectedKind}
              onChange={(e) => setSelectedKind(e.target.value as F13DrawingKind)}
              className="min-h-[36px] w-full rounded-xl border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium capitalize text-slate-800 dark:border-white/12 dark:bg-black/50 dark:text-slate-100"
            >
              <option value="diagram">Diagram (labelled)</option>
              <option value="drawing">Drawing (illustration)</option>
              <option value="chart">Chart (data)</option>
              <option value="map">Map (spatial)</option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] font-medium text-slate-600 dark:text-slate-300">
            <input
              type="checkbox"
              checked={includePhoto}
              onChange={(e) => setIncludePhoto(e.target.checked)}
              className="h-3.5 w-3.5 rounded accent-teal-600"
            />
            <span>Include 1:1 Photo (`photo: true`)</span>
          </label>

          <button
            type="button"
            data-testid={`make-f13-svg-btn-${product.id}`}
            onClick={() => void handleMakeOverlay()}
            disabled={isDrawing}
            className="inline-flex min-h-[36px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-teal-600 px-3 py-1.5 text-xs font-bold text-white whitespace-nowrap transition-colors hover:bg-teal-700 disabled:opacity-55 dark:bg-[#19E3C4] dark:text-[#07090E] dark:hover:bg-[#3df0d4] cursor-pointer"
          >
            {isDrawing ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" aria-hidden="true" />
                <span className="font-mono-tabular">F13… {elapsedSec}s</span>
              </>
            ) : (
              <>
                <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Make F13 SVG</span>
              </>
            )}
          </button>
        </div>

        {cachedDrawings.length > 0 && (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_auto]">
            <label htmlFor={`prod-cache-${product.id}`} className="sr-only">
              Saved F13 drawings
            </label>
            <select
              id={`prod-cache-${product.id}`}
              value={selectedCacheId}
              onChange={(e) => setSelectedCacheId(e.target.value)}
              className="min-h-[34px] min-w-0 w-full rounded-xl border border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-700 dark:border-white/12 dark:bg-black/50 dark:text-slate-200"
            >
              <option value="">Choose saved local F13 cache…</option>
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
              className="inline-flex min-h-[34px] items-center justify-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-semibold text-slate-700 whitespace-nowrap hover:bg-slate-100 disabled:opacity-40 dark:border-white/12 dark:bg-white/5 dark:text-slate-200 dark:hover:bg-white/10 cursor-pointer"
            >
              <FolderOpen className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Attach</span>
            </button>
          </div>
        )}

        {statusMsg && <p className="text-[11px] font-medium text-teal-700 dark:text-[#19E3C4]">{statusMsg}</p>}
        {errorMsg && (
          <p role="alert" className="text-[11px] font-medium text-rose-600 dark:text-[#FF4D5E]">
            {errorMsg}
          </p>
        )}
      </div>

      {/* Buy link + Seller Facts */}
      <div className="space-y-2 border-t border-slate-200/90 pt-3 dark:border-white/10">
        <div>
          <label
            htmlFor={`prod-buy-${product.id}`}
            className="block text-[11px] font-medium text-slate-500 dark:text-slate-400"
          >
            Plain-text buy link
          </label>
          <input
            id={`prod-buy-${product.id}`}
            type="text"
            value={product.buyLink}
            onChange={(e) => onUpdate({ ...product, buyLink: e.target.value })}
            placeholder="shop.example/product"
            className="font-mono-tabular mt-1 min-h-[34px] w-full rounded-xl border border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-800 dark:border-white/12 dark:bg-black/40 dark:text-slate-200"
          />
        </div>

        <div>
          <div className="flex items-center justify-between">
            <label
              htmlFor={`prod-facts-${product.id}`}
              className="text-[11px] font-medium text-slate-500 dark:text-slate-400"
            >
              Seller facts (one per line)
            </label>
            <span className="font-mono-tabular text-[11px] text-slate-400 dark:text-slate-500">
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
            className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs leading-relaxed text-slate-800 dark:border-white/12 dark:bg-black/40 dark:text-slate-200"
          />
        </div>
      </div>
    </article>
  );
}
