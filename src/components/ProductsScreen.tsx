/**
 * Products Catalog & ClickHouse Inventory Screen for Co-Host
 *
 * Feature Overview:
 * Displays all seller products persisted in `localStorage` and synchronized
 * with ClickHouse Cloud (`cohost_products`) inside Co-Host's Daylight Light /
 * Studio Dark workspace. Queries `GET /api/cache` from an optional local F13
 * relay while also supporting direct F13 Espresso Cloud generation (55
 * languages, text-only or reference image, `photo: true`, Gemini prompt
 * curation, and animated SVG build previews).
 *
 * Use Cases:
 * - Preparing F13 overlays, seller specs, SKUs, stock levels, and multilingual SVGs.
 * - Syncing the entire catalog directly to ClickHouse `cohost_products`.
 */

import { Database, Loader2, Plus, RefreshCw, RotateCcw } from 'lucide-react';
import { useCallback, useState } from 'react';
import { listCachedDrawings } from '../services/localServerClient';
import { syncProductInventoryClient } from '../services/partnerApiClient';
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
 * Render the Daylight/Dark Products catalog & F13 Espresso Studio screen.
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
  const [syncingInventory, setSyncingInventory] = useState(false);
  const [inventoryNotice, setInventoryNotice] = useState<string | null>(null);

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

  const handleSyncInventory = async () => {
    logFunctionCall('ProductsScreen.handleSyncInventory', { count: products.length });
    setSyncingInventory(true);
    setInventoryNotice(null);
    try {
      const res = await syncProductInventoryClient(products);
      setInventoryNotice(
        res.source === 'clickhouse'
          ? `Synced ${res.count} products to ClickHouse Cloud (cohost_products).`
          : `Synced ${res.count} products to server inventory store.`
      );
    } catch {
      setInventoryNotice('Could not reach inventory API.');
    } finally {
      setSyncingInventory(false);
    }
  };

  // Optional local :8013 cache can be refreshed on demand via the button in the header.

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Products &amp; F13 Espresso Studio
          </h1>
          <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
            Gemini-curated prompts, 55-language F13 vector overlays (text or photo input), and ClickHouse inventory sync.
          </p>
          {inventoryNotice && (
            <p className="mt-1 text-xs font-semibold text-teal-700 dark:text-[#19E3C4]">
              {inventoryNotice}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="sync-clickhouse-inventory-btn"
            onClick={() => void handleSyncInventory()}
            disabled={syncingInventory}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 whitespace-nowrap shadow-sm transition-colors hover:border-teal-400 hover:text-teal-700 dark:border-white/12 dark:bg-white/5 dark:text-slate-200 dark:hover:bg-white/10 cursor-pointer"
          >
            {syncingInventory ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0 text-amber-600 dark:text-[#FFB020]" aria-hidden="true" />
            ) : (
              <Database className="h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-[#FFB020]" aria-hidden="true" />
            )}
            <span>Sync ClickHouse</span>
          </button>

          <button
            type="button"
            onClick={() => void refreshCache()}
            disabled={cacheState === 'loading'}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 whitespace-nowrap shadow-sm transition-colors hover:bg-slate-50 dark:border-white/12 dark:bg-white/5 dark:text-slate-200 dark:hover:bg-white/10 cursor-pointer"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 shrink-0 ${cacheState === 'loading' ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            <span>
              {cacheState === 'loaded'
                ? `Saved cache (${cachedDrawings.length})`
                : cacheState === 'offline'
                  ? 'F13 Cloud Ready'
                  : 'Refresh cache'}
            </span>
          </button>

          <button
            type="button"
            onClick={onResetCatalog}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 whitespace-nowrap shadow-sm transition-colors hover:bg-slate-50 dark:border-white/12 dark:bg-white/5 dark:text-slate-200 dark:hover:bg-white/10 cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Reset seed</span>
          </button>

          <button
            type="button"
            data-testid="products-add-btn"
            onClick={onAddProduct}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-teal-600 px-4 py-1.5 text-xs font-bold text-white whitespace-nowrap shadow-sm transition-colors hover:bg-teal-700 dark:bg-[#19E3C4] dark:text-[#07090E] dark:hover:bg-[#3df0d4] cursor-pointer"
          >
            <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Add product</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2 2xl:grid-cols-3">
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
