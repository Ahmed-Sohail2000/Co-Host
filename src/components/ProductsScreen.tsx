/**
 * Products Catalog Screen for Co-Host
 *
 * Feature Overview:
 * Displays all seller products persisted in `localStorage` inside Co-Host's
 * dark-glass broadcast design system (`#07090E` canvas, `.cohost-glass` cards,
 * `#19E3C4` electric teal actions). Queries `GET /api/cache` from the local
 * F13 server so sellers can attach saved drawings in one click, or generate
 * new labelled vector overlays from uploaded product photos in up to 6 languages.
 *
 * Use Cases:
 * - Preparing F13 overlays, seller specs, and multilingual SVGs before a show.
 * - Opening the Add Product photo-to-F13 modal or resetting the demo catalog.
 */

import { Plus, RefreshCw, RotateCcw } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { listCachedDrawings } from '../services/localServerClient';
import type { CacheListItem, Product, SupportedLang } from '../types/cohost';
import { logFunctionCall } from '../utils/logger';
import { ProductCard } from './ProductCard';

interface ProductsScreenProps {
  products: Product[];
  serverBaseUrl: string;
  onUpdateProduct: (updated: Product) => void;
  onAddProduct: () => void;
  onResetCatalog: () => void;
  onGoLive: (productId: string, lang: SupportedLang) => void;
}

/**
 * Render the dark-glass Products catalog screen.
 *
 * @param props - Product list, local server URL, and catalog actions.
 * @returns Products screen layout.
 */
export function ProductsScreen({
  products,
  serverBaseUrl,
  onUpdateProduct,
  onAddProduct,
  onResetCatalog,
  onGoLive,
}: ProductsScreenProps) {
  const [cachedDrawings, setCachedDrawings] = useState<CacheListItem[]>([]);
  const [cacheState, setCacheState] = useState<'idle' | 'loading' | 'loaded' | 'offline'>('idle');

  const refreshCache = useCallback(async () => {
    logFunctionCall('ProductsScreen.refreshCache', { serverBaseUrl });
    setCacheState('loading');
    try {
      const items = await listCachedDrawings(serverBaseUrl);
      setCachedDrawings(items);
      setCacheState('loaded');
    } catch {
      setCachedDrawings([]);
      setCacheState('offline');
    }
  }, [serverBaseUrl]);

  useEffect(() => {
    void refreshCache();
  }, [refreshCache]);

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-white">
            Products
          </h1>
          <p className="mt-1 text-xs text-slate-400">
            Seller facts, product photos, and F13 labelled vector overlays per language.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void refreshCache()}
            disabled={cacheState === 'loading'}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-white/12 bg-white/5 px-3 py-1.5 text-xs font-semibold text-slate-200 whitespace-nowrap transition-colors hover:bg-white/10 cursor-pointer"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 shrink-0 ${cacheState === 'loading' ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            <span>
              {cacheState === 'loaded'
                ? `Saved cache (${cachedDrawings.length})`
                : cacheState === 'offline'
                  ? 'Cache offline'
                  : 'Refresh cache'}
            </span>
          </button>

          <button
            type="button"
            onClick={onResetCatalog}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-white/12 bg-white/5 px-3 py-1.5 text-xs font-semibold text-slate-200 whitespace-nowrap transition-colors hover:bg-white/10 cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Reset seed</span>
          </button>

          <button
            type="button"
            onClick={onAddProduct}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-[#19E3C4] px-4 py-1.5 text-xs font-bold text-[#07090E] whitespace-nowrap transition-colors hover:bg-[#3df0d4] cursor-pointer"
          >
            <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Add product</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {products.map((product) => (
          <ProductCard
            key={product.id}
            product={product}
            serverBaseUrl={serverBaseUrl}
            cachedDrawings={cachedDrawings}
            onUpdate={onUpdateProduct}
            onGoLive={onGoLive}
          />
        ))}
      </div>
    </div>
  );
}
