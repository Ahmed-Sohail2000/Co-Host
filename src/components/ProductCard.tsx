/**
 * Product Configuration Card for Co-Host
 *
 * Feature Overview:
 * Dark-glass product catalog card managing:
 * - Editable product name, price, buy link, and seller facts (one per line).
 * - Reference photo uploader (PNG/JPEG/WebP <= 5 MB) with preview.
 * - Per-language F13 overlay switcher (`en, de, tr, ar, fr, es`) with safe
 *   sanitized SVG thumbnail preview (mounted via `sanitizeSvgToElement`).
 * - "Make overlay" action: sends uploaded photo to `POST /api/draw` with
 *   `labels: true`, storing returned `svgId` + `svg` and tracking elapsed seconds.
 * - "Use saved drawing" picker: loads a cached F13 SVG from `GET /api/cache/{id}`.
 * - "Upload SVG" local fallback.
 *
 * Use Cases:
 * - Preparing multi-language F13 drawings and seller-verified facts before live shows.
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
 * Render an editable dark-glass product card with F13 overlay generation and cache picker.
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
    if (!host) return;
    host.replaceChildren();
    if (!currentSvg) return;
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
    onUpdate({ ...product, drawStatus: 'drawing' });

    try {
      const result = await drawWithF13(
        serverBaseUrl,
        {
          request: `A clean labelled product drawing of ${product.name}`,
          labels: true,
          language: selectedLang,
          image: product.photoDataUrl,
        },
        (sec) => setElapsedSec(sec)
      );
      onUpdate({
        ...product,
        svgId: result.cacheId ?? product.svgId,
        drawStatus: 'ready',
        svgs: {
          ...product.svgs,
          [selectedLang]: result.svg,
        },
      });
      setStatusMsg(`Overlay generated in ${result.seconds}s (${selectedLang.toUpperCase()}).`);
    } catch (err) {
      onUpdate({ ...product, drawStatus: 'failed' });
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Could not reach F13 proxy. Check your local server in Setup.'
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
      setStatusMsg(`Loaded ${file.name} into ${selectedLang.toUpperCase()}.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Invalid SVG file.');
    }
  };

  return (
    <article className="cohost-glass flex flex-col gap-4 p-5">
      {/* Product identity & Go Live */}
      <div className="flex flex-wrap items-start justify-between gap-2.5 border-b border-white/10 pb-3">
        <div className="grid flex-1 grid-cols-1 gap-2 sm:grid-cols-3">
          <div className="sm:col-span-2">
            <label htmlFor={`prod-name-${product.id}`} className="block text-[11px] font-medium text-slate-400">
              Product name
            </label>
            <input
              id={`prod-name-${product.id}`}
              type="text"
              value={product.name}
              onChange={(e) => onUpdate({ ...product, name: e.target.value })}
              className="mt-1 min-h-[36px] w-full rounded-xl border border-white/12 bg-black/40 px-2.5 py-1.5 text-sm font-semibold text-white"
            />
          </div>
          <div>
            <label htmlFor={`prod-price-${product.id}`} className="block text-[11px] font-medium text-slate-400">
              Price
            </label>
            <input
              id={`prod-price-${product.id}`}
              type="text"
              value={product.price}
              onChange={(e) => onUpdate({ ...product, price: e.target.value })}
              className="font-mono-tabular mt-1 min-h-[36px] w-full rounded-xl border border-white/12 bg-black/40 px-2.5 py-1.5 text-sm font-semibold text-[#19E3C4]"
            />
          </div>
        </div>

        <button
          type="button"
          onClick={() => onGoLive(product.id, selectedLang)}
          className="inline-flex min-h-[36px] items-center gap-1 rounded-xl border border-[#19E3C4]/35 bg-[#19E3C4]/10 px-3 py-1.5 text-xs font-semibold text-[#19E3C4] whitespace-nowrap transition-colors hover:bg-[#19E3C4]/20 cursor-pointer"
        >
          <span>Pin Live</span>
          <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>

      {/* Photo & F13 drawing thumbnails */}
      <div className="grid grid-cols-2 gap-3">
        <div className="flex flex-col gap-1.5">
          <span className="text-[11px] font-medium text-slate-400">Product photo</span>
          <div className="relative flex aspect-square items-center justify-center overflow-hidden rounded-xl border border-white/10 bg-black/40">
            {product.photoDataUrl ? (
              <img
                src={product.photoDataUrl}
                alt={`${product.name} reference`}
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover"
              />
            ) : (
              <span className="px-3 text-center text-[11px] text-slate-500">No photo</span>
            )}
          </div>
          <label className="inline-flex min-h-[36px] cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-white/12 bg-white/5 px-2.5 py-1 text-xs font-medium text-slate-200 transition-colors hover:bg-white/10">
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
          <div className="flex items-center justify-between text-[11px] text-slate-400">
            <span className="font-medium">F13 SVG ({selectedLang.toUpperCase()})</span>
            <span className="font-mono-tabular text-slate-500">
              {availableLangs.length > 0 ? availableLangs.join(', ') : 'none'}
            </span>
          </div>
          <div className="flex aspect-square items-center justify-center overflow-hidden rounded-xl border border-white/10 bg-white p-2">
            {currentSvg ? (
              <div ref={svgPreviewRef} className="h-full w-full" />
            ) : (
              <span className="px-3 text-center text-[11px] text-slate-500">
                No SVG ({selectedLang.toUpperCase()})
              </span>
            )}
          </div>
          <label className="inline-flex min-h-[36px] cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-white/12 bg-white/5 px-2.5 py-1 text-xs font-medium text-slate-200 transition-colors hover:bg-white/10">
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

      {/* Overlay language + F13 Make Overlay + Saved Drawing */}
      <div className="space-y-2 border-t border-white/10 pt-3">
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor={`prod-lang-${product.id}`} className="sr-only">
            Overlay label language
          </label>
          <select
            id={`prod-lang-${product.id}`}
            value={selectedLang}
            onChange={(e) => setSelectedLang(e.target.value as SupportedLang)}
            className="min-h-[38px] rounded-xl border border-white/12 bg-black/50 px-2.5 py-1.5 text-xs font-medium text-slate-100"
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
            className="inline-flex min-h-[38px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#19E3C4] px-3 py-1.5 text-xs font-bold text-[#07090E] whitespace-nowrap transition-colors hover:bg-[#3df0d4] disabled:opacity-55 cursor-pointer"
          >
            {isDrawing ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" aria-hidden="true" />
                <span className="font-mono-tabular">Drawing… {elapsedSec}s</span>
              </>
            ) : (
              <>
                <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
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
            className="min-h-[36px] min-w-0 w-full rounded-xl border border-white/12 bg-black/50 px-2.5 py-1 text-xs text-slate-200"
          >
            <option value="">
              {cachedDrawings.length > 0
                ? 'Choose saved F13 drawing…'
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
            className="inline-flex min-h-[36px] items-center justify-center gap-1 rounded-xl border border-white/12 bg-white/5 px-3 py-1 text-xs font-semibold text-slate-200 whitespace-nowrap hover:bg-white/10 disabled:opacity-40 cursor-pointer"
          >
            <FolderOpen className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Attach</span>
          </button>
        </div>

        {statusMsg && <p className="text-[11px] text-[#19E3C4]">{statusMsg}</p>}
        {errorMsg && (
          <p role="alert" className="text-[11px] font-medium text-[#FF4D5E]">
            {errorMsg}
          </p>
        )}
      </div>

      {/* Buy link + Seller Facts */}
      <div className="space-y-2.5 border-t border-white/10 pt-3">
        <div>
          <label htmlFor={`prod-buy-${product.id}`} className="block text-[11px] font-medium text-slate-400">
            Plain-text buy link
          </label>
          <input
            id={`prod-buy-${product.id}`}
            type="text"
            value={product.buyLink}
            onChange={(e) => onUpdate({ ...product, buyLink: e.target.value })}
            placeholder="shop.example/product"
            className="font-mono-tabular mt-1 min-h-[34px] w-full rounded-xl border border-white/12 bg-black/40 px-2.5 py-1 text-xs text-slate-200"
          />
        </div>

        <div>
          <div className="flex items-center justify-between">
            <label htmlFor={`prod-facts-${product.id}`} className="text-[11px] font-medium text-slate-400">
              Seller facts (one per line)
            </label>
            <span className="font-mono-tabular text-[11px] text-slate-500">
              {product.facts.length} facts
            </span>
          </div>
          <textarea
            id={`prod-facts-${product.id}`}
            rows={4}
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
            className="mt-1 w-full rounded-xl border border-white/12 bg-black/40 px-2.5 py-2 text-xs leading-relaxed text-slate-200"
          />
        </div>
      </div>
    </article>
  );
}
