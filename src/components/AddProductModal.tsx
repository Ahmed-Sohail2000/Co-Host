/**
 * Add Product Modal (Photo-to-F13-Overlay Flow) for Co-Host
 *
 * Feature Overview:
 * Lets the host add a new product mid-show or during prep from the Show Tray
 * or Products screen:
 * - Upload a product photo (PNG/JPEG/WebP <= 5 MB)
 * - Enter Name, Price, Parts to label (4–8 parts), and Seller Facts
 * - Submitting saves the product immediately and triggers a non-blocking
 *   background F13 draw (`POST ${SERVER}/api/draw`) with
 *   `"A clean labelled product drawing of <name>, labelling: <parts>"`
 *   so the seller never freezes while F13 draws.
 *
 * Use Cases:
 * - Quickly introducing an unscripted item during a live shopping stream.
 */

import { ImagePlus, Sparkles, X } from 'lucide-react';
import { useState } from 'react';
import { APP_CONFIG } from '../config/appConfig';
import { logFunctionCall } from '../utils/logger';

export interface NewProductInput {
  name: string;
  price: string;
  buyLink: string;
  parts: string[];
  facts: string[];
  photoDataUrl?: string;
}

interface AddProductModalProps {
  isOpen: boolean;
  onClose: () => void;
  onCreateProduct: (input: NewProductInput) => void;
}

/**
 * Render the modal dialog for adding a product with an optional photo and F13 part list.
 *
 * @param props - Open state, close handler, and create callback.
 * @returns Accessible dark glass modal or null when closed.
 */
export function AddProductModal({
  isOpen,
  onClose,
  onCreateProduct,
}: AddProductModalProps) {
  const [name, setName] = useState('');
  const [price, setPrice] = useState('€79');
  const [buyLink, setBuyLink] = useState('');
  const [partsText, setPartsText] = useState('Top handle, Main body, Control button, Charging port');
  const [factsText, setFactsText] = useState('');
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
      factCount: facts.length,
      hasPhoto: Boolean(photoDataUrl),
    });

    onCreateProduct({
      name: trimmedName,
      price: price.trim() || '€49',
      buyLink: buyLink.trim() || `shop.cohost.demo/${slug || 'item'}`,
      parts: parts.length >= 2 ? parts : ['Top section', 'Main body', 'Detail trim', 'Base'],
      facts:
        facts.length > 0
          ? facts
          : [`${trimmedName} · ${price.trim() || '€49'}`, 'Verified live on stream'],
      photoDataUrl,
    });

    setName('');
    setPrice('€79');
    setBuyLink('');
    setFactsText('');
    setPhotoDataUrl(undefined);
    setErrorMsg(null);
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Add product to show"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
    >
      <div className="cohost-glass-solid w-full max-w-lg overflow-hidden shadow-2xl">
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-[#19E3C4]" aria-hidden="true" />
            <h2 className="font-display text-base font-bold text-white">Add product</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close add product dialog"
            className="flex h-8 w-8 items-center justify-center rounded-xl border border-white/10 bg-white/5 text-slate-300 hover:bg-white/10 hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-5">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label htmlFor="add-prod-name" className="block text-xs font-medium text-slate-300">
                Product name
              </label>
              <input
                id="add-prod-name"
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ceramic pour-over kettle"
                className="mt-1 min-h-[40px] w-full rounded-xl border border-white/12 bg-black/40 px-3 py-2 text-sm text-white placeholder:text-slate-500"
              />
            </div>
            <div>
              <label htmlFor="add-prod-price" className="block text-xs font-medium text-slate-300">
                Price
              </label>
              <input
                id="add-prod-price"
                type="text"
                value={price}
                onChange={(e) => setPrice(e.target.value)}
                placeholder="€79"
                className="font-mono-tabular mt-1 min-h-[40px] w-full rounded-xl border border-white/12 bg-black/40 px-3 py-2 text-sm text-white placeholder:text-slate-500"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-[120px_1fr]">
            <label className="flex aspect-square cursor-pointer flex-col items-center justify-center overflow-hidden rounded-xl border border-dashed border-white/20 bg-black/35 text-center transition-colors hover:border-[#19E3C4]/60">
              {photoDataUrl ? (
                <img
                  src={photoDataUrl}
                  alt="Product upload preview"
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="flex flex-col items-center gap-1 px-2 text-[11px] text-slate-400">
                  <ImagePlus className="h-5 w-5 text-[#19E3C4]" aria-hidden="true" />
                  <span>Photo (&le;5 MB)</span>
                </div>
              )}
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={handlePhotoChange}
                className="sr-only"
              />
            </label>

            <div className="space-y-3">
              <div>
                <label htmlFor="add-prod-parts" className="block text-xs font-medium text-slate-300">
                  Parts to label on F13 overlay (4–8, comma separated)
                </label>
                <input
                  id="add-prod-parts"
                  type="text"
                  value={partsText}
                  onChange={(e) => setPartsText(e.target.value)}
                  className="mt-1 min-h-[38px] w-full rounded-xl border border-white/12 bg-black/40 px-3 py-1.5 text-xs text-white"
                />
              </div>
              <div>
                <label htmlFor="add-prod-buy" className="block text-xs font-medium text-slate-300">
                  Plain-text buy link
                </label>
                <input
                  id="add-prod-buy"
                  type="text"
                  value={buyLink}
                  onChange={(e) => setBuyLink(e.target.value)}
                  placeholder="shop.cohost.demo/kettle"
                  className="font-mono-tabular mt-1 min-h-[38px] w-full rounded-xl border border-white/12 bg-black/40 px-3 py-1.5 text-xs text-white placeholder:text-slate-500"
                />
              </div>
            </div>
          </div>

          <div>
            <label htmlFor="add-prod-facts" className="block text-xs font-medium text-slate-300">
              Seller facts (one per line — Gemini will only quote these)
            </label>
            <textarea
              id="add-prod-facts"
              rows={3}
              value={factsText}
              onChange={(e) => setFactsText(e.target.value)}
              placeholder={'800 ml capacity, matte stainless steel\nGooseneck spout for slow pour control\n2-year warranty, ships in 48 hours'}
              className="mt-1 w-full rounded-xl border border-white/12 bg-black/40 px-3 py-2 text-xs text-white placeholder:text-slate-500"
            />
          </div>

          {errorMsg && (
            <p role="alert" className="text-xs font-medium text-[#FF4D5E]">
              {errorMsg}
            </p>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[40px] rounded-xl border border-white/12 bg-white/5 px-4 py-2 text-xs font-semibold text-slate-200 hover:bg-white/10 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              data-testid="add-product-submit"
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#19E3C4] px-4 py-2 text-xs font-bold text-[#07090E] hover:bg-[#3df0d4] cursor-pointer"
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
