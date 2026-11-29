/**
 * Add Product Modal (Text or Photo -> Gemini Prompt Curator -> F13 Espresso SVG)
 *
 * Feature Overview:
 * Lets the host add a new product mid-show or during prep from the Show Tray
 * or Products screen in Daylight Light Mode or Studio Dark Mode:
 * - Works with **text-only** OR an uploaded **reference photo** (PNG/JPEG/WebP <= 5 MB).
 * - Includes **all 55 F13 languages**, **Drawing Kind** (`diagram | drawing | chart | map`),
 *   **`photo: true` toggle** for 1:1 aligned photo cross-fade, SKU/Stock fields
 *   for ClickHouse `cohost_products`, and a **Curate with Gemini** button that
 *   crafts an uncluttered F13 SVG prompt before launching the non-blocking draw.
 *
 * Use Cases:
 * - Introducing an unscripted item during a live stream without freezing the show.
 */

import { ImagePlus, Loader2, Sparkles, Wand2, X } from 'lucide-react';
import { useState } from 'react';
import { APP_CONFIG } from '../config';
import { logFunctionCall } from '../logger';
import { curateF13PromptClient } from '../services/geminiApiClient';
import type { F13DrawingKind, F13LanguageCode } from '../types/cohost';

export interface NewProductInput {
  name: string;
  price: string;
  buyLink: string;
  parts: string[];
  facts: string[];
  photoDataUrl?: string;
  language?: F13LanguageCode;
  kind?: F13DrawingKind;
  includePhoto?: boolean;
  curatedPrompt?: string;
  sku?: string;
  stockQty?: number;
  category?: string;
}

interface AddProductModalProps {
  isOpen: boolean;
  onClose: () => void;
  onCreateProduct: (input: NewProductInput) => void;
}

/**
 * Render the modal dialog for adding a product with text or photo + F13 Espresso options.
 *
 * @param props - Open state, close handler, and create callback.
 * @returns Accessible studio modal or null when closed.
 */
export function AddProductModal({
  isOpen,
  onClose,
  onCreateProduct,
}: AddProductModalProps) {
  const [name, setName] = useState('');
  const [price, setPrice] = useState('€79');
  const [sku, setSku] = useState('');
  const [stockQty, setStockQty] = useState(15);
  const [buyLink, setBuyLink] = useState('');
  const [partsText, setPartsText] = useState('Top handle, Main body, Control button, Charging port');
  const [factsText, setFactsText] = useState('');
  const [language, setLanguage] = useState<F13LanguageCode>('en');
  const [kind, setKind] = useState<F13DrawingKind>('diagram');
  const [includePhoto, setIncludePhoto] = useState<boolean>(APP_CONFIG.f13Espresso.alwaysRequestPhoto);
  const [curatedPrompt, setCuratedPrompt] = useState('');
  const [isCurating, setIsCurating] = useState(false);
  const [photoDataUrl, setPhotoDataUrl] = useState<string | undefined>(undefined);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (!isOpen) return null;

  const handlePhotoChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    logFunctionCall('AddProductModal.handlePhotoChange', {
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
        setPhotoDataUrl(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleCurate = async () => {
    const trimmed = name.trim();
    if (!trimmed) {
      setErrorMsg('Enter a product name before curating with Gemini.');
      return;
    }
    setErrorMsg(null);
    setIsCurating(true);
    try {
      const res = await curateF13PromptClient({
        productName: trimmed,
        idea: curatedPrompt || `Label parts: ${partsText}`,
        facts: factsText
          .split('\n')
          .map((l) => l.trim())
          .filter(Boolean),
        language,
        kind,
        photo: includePhoto,
        imageDataUrl: photoDataUrl,
      });
      setCuratedPrompt(res.prompt);
      setKind(res.kind);
      if (res.suggestedLabels.length >= 2) {
        setPartsText(res.suggestedLabels.join(', '));
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gemini prompt curation failed.');
    } finally {
      setIsCurating(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName) {
      setErrorMsg('Enter a product name.');
      return;
    }
    const parts = partsText
      .split(/[,;\n]/)
      .map((p) => p.trim())
      .filter(Boolean)
      .slice(0, 8);
    const facts = factsText
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);

    const slug = trimmedName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');

    logFunctionCall('AddProductModal.handleSubmit', {
      name: trimmedName,
      partCount: parts.length,
      language,
      kind,
      includePhoto,
      hasPhoto: Boolean(photoDataUrl),
    });

    onCreateProduct({
      name: trimmedName,
      price: price.trim() || '€49',
      sku: sku.trim() || `SKU-${(slug || 'ITEM').slice(0, 8).toUpperCase()}`,
      stockQty: Math.max(0, stockQty),
      category: 'Live Drop',
      buyLink: buyLink.trim() || `shop.cohost.demo/${slug || 'item'}`,
      parts: parts.length >= 2 ? parts : ['Top section', 'Main body', 'Detail trim', 'Base'],
      facts:
        facts.length > 0
          ? facts
          : [`${trimmedName} · ${price.trim() || '€49'}`, 'Verified live on stream'],
      photoDataUrl,
      language,
      kind,
      includePhoto,
      curatedPrompt: curatedPrompt.trim() || undefined,
    });

    setName('');
    setPrice('€79');
    setSku('');
    setStockQty(15);
    setBuyLink('');
    setFactsText('');
    setCuratedPrompt('');
    setPhotoDataUrl(undefined);
    setErrorMsg(null);
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Add product to show"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm"
    >
      <div className="cohost-glass-solid cohost-panel-enter max-h-[92vh] w-full max-w-xl overflow-y-auto shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-white/10">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-teal-600 dark:text-[#19E3C4]" aria-hidden="true" />
            <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
              Add product &amp; F13 Espresso SVG
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close add product dialog"
            className="flex h-8 w-8 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:border-white/10 dark:bg-white/5 dark:text-slate-300 dark:hover:bg-white/10 dark:hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5 p-5">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
            <div className="sm:col-span-2">
              <label htmlFor="add-prod-name" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Product name
              </label>
              <input
                id="add-prod-name"
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ceramic pour-over kettle"
                className="mt-1 min-h-[38px] w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-900 placeholder:text-slate-400 dark:border-white/12 dark:bg-black/40 dark:text-white"
              />
            </div>
            <div>
              <label htmlFor="add-prod-price" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Price
              </label>
              <input
                id="add-prod-price"
                type="text"
                value={price}
                onChange={(e) => setPrice(e.target.value)}
                placeholder="€79"
                className="font-mono-tabular mt-1 min-h-[38px] w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-900 dark:border-white/12 dark:bg-black/40 dark:text-white"
              />
            </div>
            <div>
              <label htmlFor="add-prod-stock" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Stock qty
              </label>
              <input
                id="add-prod-stock"
                type="number"
                min={0}
                value={stockQty}
                onChange={(e) => setStockQty(Math.max(0, Number(e.target.value) || 0))}
                className="font-mono-tabular mt-1 min-h-[38px] w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-900 dark:border-white/12 dark:bg-black/40 dark:text-white"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-[116px_1fr]">
            <label className="flex aspect-square cursor-pointer flex-col items-center justify-center overflow-hidden rounded-xl border border-dashed border-slate-300 bg-slate-50 text-center transition-colors hover:border-teal-500 dark:border-white/20 dark:bg-black/35 dark:hover:border-[#19E3C4]/60">
              {photoDataUrl ? (
                <img
                  src={photoDataUrl}
                  alt="Product upload preview"
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="flex flex-col items-center gap-1 px-2 text-[11px] text-slate-500 dark:text-slate-400">
                  <ImagePlus className="h-5 w-5 text-teal-600 dark:text-[#19E3C4]" aria-hidden="true" />
                  <span>Optional photo</span>
                </div>
              )}
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={handlePhotoChange}
                className="sr-only"
              />
            </label>

            <div className="space-y-2.5">
              <div>
                <label htmlFor="add-prod-parts" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Parts to label on F13 overlay (4–8, comma separated)
                </label>
                <input
                  id="add-prod-parts"
                  type="text"
                  value={partsText}
                  onChange={(e) => setPartsText(e.target.value)}
                  className="mt-1 min-h-[36px] w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-900 dark:border-white/12 dark:bg-black/40 dark:text-white"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label htmlFor="add-prod-lang" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                    Label language (55)
                  </label>
                  <select
                    id="add-prod-lang"
                    value={language}
                    onChange={(e) => setLanguage(e.target.value as F13LanguageCode)}
                    className="mt-0.5 min-h-[34px] w-full rounded-xl border border-slate-200 bg-white px-2 text-xs text-slate-900 dark:border-white/12 dark:bg-black/50 dark:text-white"
                  >
                    {APP_CONFIG.f13Languages.map((l) => (
                      <option key={l.code} value={l.code}>
                        {l.code} · {l.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="add-prod-kind" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                    F13 style
                  </label>
                  <select
                    id="add-prod-kind"
                    value={kind}
                    onChange={(e) => setKind(e.target.value as F13DrawingKind)}
                    className="mt-0.5 min-h-[34px] w-full rounded-xl border border-slate-200 bg-white px-2 text-xs text-slate-900 dark:border-white/12 dark:bg-black/50 dark:text-white"
                  >
                    <option value="diagram">Diagram</option>
                    <option value="drawing">Drawing</option>
                    <option value="chart">Chart</option>
                    <option value="map">Map</option>
                  </select>
                </div>
              </div>
            </div>
          </div>

          {/* Gemini Frontier Prompt Curator */}
          <div>
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="add-prod-prompt" className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Curated F13 prompt (optional — Gemini refines for crisp labels)
              </label>
              <button
                type="button"
                disabled={isCurating}
                onClick={() => void handleCurate()}
                className="inline-flex items-center gap-1 rounded-lg bg-teal-500/12 px-2 py-0.5 text-[11px] font-semibold text-teal-800 hover:bg-teal-500/20 dark:bg-[#19E3C4]/15 dark:text-[#19E3C4] cursor-pointer"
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
              id="add-prod-prompt"
              rows={2}
              value={curatedPrompt}
              onChange={(e) => setCuratedPrompt(e.target.value)}
              placeholder="Leave blank for automatic prompt, or click Curate with Gemini…"
              className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 dark:border-white/12 dark:bg-black/40 dark:text-white"
            />
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div>
              <label htmlFor="add-prod-sku" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                SKU (ClickHouse Inventory)
              </label>
              <input
                id="add-prod-sku"
                type="text"
                value={sku}
                onChange={(e) => setSku(e.target.value)}
                placeholder="SKU-KETTLE-01"
                className="font-mono-tabular mt-0.5 min-h-[34px] w-full rounded-xl border border-slate-200 bg-white px-3 text-xs text-slate-900 dark:border-white/12 dark:bg-black/40 dark:text-white"
              />
            </div>
            <div>
              <label htmlFor="add-prod-buy" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                Plain-text buy link
              </label>
              <input
                id="add-prod-buy"
                type="text"
                value={buyLink}
                onChange={(e) => setBuyLink(e.target.value)}
                placeholder="shop.cohost.demo/kettle"
                className="font-mono-tabular mt-0.5 min-h-[34px] w-full rounded-xl border border-slate-200 bg-white px-3 text-xs text-slate-900 dark:border-white/12 dark:bg-black/40 dark:text-white"
              />
            </div>
          </div>

          <div>
            <label htmlFor="add-prod-facts" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Seller facts (one per line — Gemini will only quote these)
            </label>
            <textarea
              id="add-prod-facts"
              rows={2}
              value={factsText}
              onChange={(e) => setFactsText(e.target.value)}
              placeholder={'800 ml capacity, matte stainless steel\nGooseneck spout for slow pour control'}
              className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 dark:border-white/12 dark:bg-black/40 dark:text-white"
            />
          </div>

          <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-600 dark:text-slate-300">
            <input
              type="checkbox"
              checked={includePhoto}
              onChange={(e) => setIncludePhoto(e.target.checked)}
              className="h-3.5 w-3.5 rounded accent-teal-600"
            />
            <span>Generate 1:1 aligned photo (`photo: true`) for Stage cross-fade slider</span>
          </label>

          {errorMsg && (
            <p role="alert" className="text-xs font-medium text-rose-600 dark:text-[#FF4D5E]">
              {errorMsg}
            </p>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[40px] rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-white/12 dark:bg-white/5 dark:text-slate-200 dark:hover:bg-white/10 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              data-testid="add-product-submit"
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-teal-600 px-4 py-2 text-xs font-bold text-white hover:bg-teal-700 dark:bg-[#19E3C4] dark:text-[#07090E] dark:hover:bg-[#3df0d4] cursor-pointer"
            >
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Save &amp; Draw F13 Overlay</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
