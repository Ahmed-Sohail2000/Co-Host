/**
 * Product Configuration Card for Co-Host
 *
 * Feature Overview:
 * Manages a single product in the seller's catalog:
 * - Editable product name, price, buy link, and seller facts (one per line).
 * - Reference photo uploader (PNG/JPEG/WebP <= 5 MB) with preview.
 * - Per-language F13 overlay switcher (`en, de, tr, ar, fr, es`) with safe
 *   sanitized SVG thumbnail preview (mounted via `sanitizeSvgToElement`).
 * - "Make overlay" action: sends uploaded photo to `POST /api/draw` with
 *   `labels: true` and the chosen language, showing live elapsed seconds up to 300s.
 * - "Use saved drawing" picker: loads a cached F13 SVG from `GET /api/cache/{id}`.
 * - "Upload SVG" local fallback for offline testing.
 *
 * Use Cases:
 * - Preparing 3+ products with multi-language F13 drawings before going live.
 * - Updating seller-verified specs that ground Gemini Q&A and Audio Description.
 */

import { ArrowUpRight, FolderOpen, ImagePlus, Loader2, Sparkles, Upload } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { APP_CONFIG } from '../config/appConfig';
import { drawWithF13, getCachedDrawing } from '../services/localServerClient';
import { sanitizeSvgString, sanitizeSvgToElement } from '../services/svgSanitizer';
import type { CacheListItem, Product, SupportedLang } from '../types/cohost';
import { logFunctionCall } from '../utils/logger';

interface ProductCardProps {
  product: Product;
  serverBaseUrl: string;
  cachedDrawings: CacheListItem[];
  onUpdate: (updated: Product) => void;
  onGoLive: (productId: string, lang: SupportedLang) => void;
}

/**
 * Render an editable product card with F13 overlay generation and cache picker.
 *
 * @param props - Product data, server URL, cached drawing list, and update/go-live handlers.
 * @returns Product card article element.
 */
export function ProductCard({
  product,
  serverBaseUrl,
  cachedDrawings,
  onUpdate,
  onGoLive,
}: ProductCardProps) {
  const [selectedLang, setSelectedLang] = useState<SupportedLang>('en');
  const [selectedCacheId, setSelectedCacheId] = useState<string>('');
  const [statusMsg, setStatusMsg] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isDrawing, setIsDrawing] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const svgPreviewRef = useRef<HTMLDivElement | null>(null);

  const currentSvg = product.svgs[selectedLang] || '';
  const availableLangs = Object.keys(product.svgs) as SupportedLang[];

  // Mount sanitized SVG preview safely via DOM API (never innerHTML).
  useEffect(() => {
    const host = svgPreviewRef.current;
    if (!host) {
      return;
    }
    host.replaceChildren();
    if (!currentSvg) {
      return;
    }
    try {
      const el = sanitizeSvgToElement(currentSvg);
      el.setAttribute('class', 'block h-full w-full object-contain');
      host.appendChild(el);
    } catch {
      // Ignore malformed stored SVG.
    }
  }, [currentSvg]);

  const handlePhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) {
      return;
    }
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
        setStatusMsg('Photo loaded. Click "Make overlay" to draw with F13.');
      }
    };
    reader.readAsDataURL(file);
  };

  const handleMakeOverlay = async () => {
    logFunctionCall('ProductCard.handleMakeOverlay', {
      productId: product.id,
      lang: selectedLang,
      hasPhoto: Boolean(product.photoDataUrl),
    });
    setErrorMsg(null);
    if (!product.photoDataUrl) {
      setErrorMsg('Upload a product photo first (single item on a clean background).');
      return;
    }

    setIsDrawing(true);
    setElapsedSec(0);
    setStatusMsg('Sending photo to F13 Espresso…');

    try {
      const result = await drawWithF13(
        serverBaseUrl,
        {
          request: product.name,
          labels: true,
          language: selectedLang,
          image: product.photoDataUrl,
        },
        (sec) => setElapsedSec(sec)
      );
      onUpdate({
        ...product,
        svgs: {
          ...product.svgs,
          [selectedLang]: result.svg,
        },
      });
      setStatusMsg(`Overlay generated in ${result.seconds}s (${selectedLang.toUpperCase()}).`);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Could not reach F13 proxy. Check your local server in Settings.'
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
        svgs: {
          ...product.svgs,
          [selectedLang]: fetched.svg,
        },
      });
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
    if (!file) {
      return;
    }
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
        svgs: {
          ...product.svgs,
          [selectedLang]: safeSvg,
        },
      });
      setStatusMsg(`Loaded ${file.name} into ${selectedLang.toUpperCase()}.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Invalid SVG file.');
    }
  };

  return (
    <article className="flex flex-col gap-4 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
      {/* Product identity & quick Go Live action */}
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-3 dark:border-slate-800">
        <div className="grid flex-1 grid-cols-1 gap-2 sm:grid-cols-3">
          <div className="sm:col-span-2">
            <label
              htmlFor={`prod-name-${product.id}`}
              className="block text-xs font-medium text-slate-600 dark:text-slate-400"
            >
              Product name
            </label>
            <input
              id={`prod-name-${product.id}`}
              type="text"
              value={product.name}
              onChange={(e) => onUpdate({ ...product, name: e.target.value })}
              className="mt-1 min-h-[38px] w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-semibold text-slate-950 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          </div>
          <div>
            <label
              htmlFor={`prod-price-${product.id}`}
              className="block text-xs font-medium text-slate-600 dark:text-slate-400"
            >
              Price
            </label>
            <input
              id={`prod-price-${product.id}`}
              type="text"
              value={product.price}
              onChange={(e) => onUpdate({ ...product, price: e.target.value })}
              className="font-mono-tabular mt-1 min-h-[38px] w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-semibold text-slate-950 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          </div>
        </div>

        <button
          type="button"
          onClick={() => onGoLive(product.id, selectedLang)}
          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-900 whitespace-nowrap transition-colors hover:bg-slate-100 cursor-pointer dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
        >
          <span>Open Live</span>
          <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>

      {/* Photo & F13 drawing thumbnails */}
      <div className="grid grid-cols-2 gap-3">
        <div className="flex flex-col gap-1.5">
          <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
            Product photo
          </span>
          <div className="relative flex aspect-square items-center justify-center overflow-hidden rounded-lg border border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-950">
            {product.photoDataUrl ? (
              <img
                src={product.photoDataUrl}
                alt={`${product.name} reference`}
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover"
              />
            ) : (
              <span className="px-3 text-center text-xs text-slate-500 dark:text-slate-400">
                No photo uploaded
              </span>
            )}
          </div>
          <label className="inline-flex min-h-[38px] cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800">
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
          <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-400">
            <span className="font-medium">F13 drawing ({selectedLang.toUpperCase()})</span>
            <span className="font-mono-tabular">
              {availableLangs.length > 0 ? availableLangs.join(', ') : 'none'}
            </span>
          </div>
          <div className="flex aspect-square items-center justify-center overflow-hidden rounded-lg border border-slate-200 bg-white p-2 dark:border-slate-700">
            {currentSvg ? (
              <div ref={svgPreviewRef} className="h-full w-full" />
            ) : (
              <span className="px-3 text-center text-xs text-slate-500">
                No SVG for {selectedLang.toUpperCase()}
              </span>
            )}
          </div>
          <label className="inline-flex min-h-[38px] cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800">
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

      {/* Overlay language + F13 Make Overlay + Use Saved Drawing */}
      <div className="space-y-2.5 border-t border-slate-200 pt-3 dark:border-slate-800">
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor={`prod-lang-${product.id}`} className="sr-only">
            Overlay label language
          </label>
          <select
            id={`prod-lang-${product.id}`}
            value={selectedLang}
            onChange={(e) => setSelectedLang(e.target.value as SupportedLang)}
            className="min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          >
            {APP_CONFIG.languages.map((lang) => (
              <option key={lang.code} value={lang.code}>
                {lang.code.toUpperCase()} · {lang.label}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={handleMakeOverlay}
            disabled={isDrawing}
            className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white whitespace-nowrap transition-colors hover:bg-blue-700 disabled:opacity-60 cursor-pointer"
          >
            {isDrawing ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin shrink-0" aria-hidden="true" />
                <span className="tabular-nums">Drawing… {elapsedSec}s</span>
              </>
            ) : (
              <>
                <Sparkles className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Make overlay</span>
              </>
            )}
          </button>
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_auto]">
          <label htmlFor={`prod-cache-${product.id}`} className="sr-only">
            Saved F13 drawings
          </label>
          <select
            id={`prod-cache-${product.id}`}
            value={selectedCacheId}
            onChange={(e) => setSelectedCacheId(e.target.value)}
            className="min-h-[38px] min-w-0 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          >
            <option value="">
              {cachedDrawings.length > 0
                ? 'Choose a saved drawing…'
                : 'No cached drawings loaded'}
            </option>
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
            disabled={cachedDrawings.length === 0 || !selectedCacheId}
            className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-900 whitespace-nowrap transition-colors hover:bg-slate-50 disabled:opacity-45 cursor-pointer dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:hover:bg-slate-800"
          >
            <FolderOpen className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Use saved drawing</span>
          </button>
        </div>

        {statusMsg && (
          <p className="text-xs text-slate-600 dark:text-slate-400">{statusMsg}</p>
        )}
        {errorMsg && (
          <p role="alert" className="text-xs font-medium text-red-600 dark:text-red-400">
            {errorMsg}
          </p>
        )}
      </div>

      {/* Buy link + Seller Facts */}
      <div className="space-y-3 border-t border-slate-200 pt-3 dark:border-slate-800">
        <div>
          <label
            htmlFor={`prod-buy-${product.id}`}
            className="block text-xs font-medium text-slate-600 dark:text-slate-400"
          >
            Plain-text buy link (shown on &ldquo;buy&rdquo; chat messages)
          </label>
          <input
            id={`prod-buy-${product.id}`}
            type="text"
            value={product.buyLink}
            onChange={(e) => onUpdate({ ...product, buyLink: e.target.value })}
            placeholder="shop.example/product"
            className="font-mono-tabular mt-1 min-h-[36px] w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          />
        </div>

        <div>
          <div className="flex items-center justify-between">
            <label
              htmlFor={`prod-facts-${product.id}`}
              className="text-xs font-medium text-slate-600 dark:text-slate-400"
            >
              Seller facts (one per line)
            </label>
            <span className="font-mono-tabular text-xs text-slate-500 dark:text-slate-400">
              {product.facts.length} facts
            </span>
          </div>
          <textarea
            id={`prod-facts-${product.id}`}
            rows={5}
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
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs leading-relaxed text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          />
        </div>
      </div>
    </article>
  );
}
