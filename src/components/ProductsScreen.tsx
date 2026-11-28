/**
 * Products Catalog Screen for Co-Host
 *
 * Feature Overview:
 * Displays all seller products persisted in `localStorage` (seeded with
 * Leather backpack €129, Wireless headphones €89, and Espresso machine €249,
 * each with 5 seller facts). Queries `GET /api/cache` from the local server
 * so sellers can attach saved F13 drawings in one click, or generate new
 * labelled vector overlays from uploaded product photos in up to 6 languages.
 *
 * Use Cases:
 * - Preparing F13 overlays and multilingual SVGs before going live.
 * - Adding new products or resetting the demo catalog.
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
 * Render the Products preparation screen.
 *
 * @param props - Product array, server base URL, and catalog actions.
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
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-950 dark:text-white">
            Product catalog
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Manage seller specs, product photos, and F13 labelled overlays per language. Stored in localStorage.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void refreshCache()}
            disabled={cacheState === 'loading'}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-800 whitespace-nowrap transition-colors hover:bg-slate-50 cursor-pointer dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <RefreshCw
              className={`h-4 w-4 shrink-0 ${cacheState === 'loading' ? 'animate-spin' : ''}`}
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
            className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-800 whitespace-nowrap transition-colors hover:bg-slate-50 cursor-pointer dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <RotateCcw className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Reset seed</span>
          </button>

          <button
            type="button"
            onClick={onAddProduct}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white whitespace-nowrap transition-colors hover:bg-blue-700 cursor-pointer"
          >
            <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Add product</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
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
