/**
 * IndexedDB Offline Asset Cache for Co-Host Studio (`src/services/assetCache.ts`)
 *
 * Feature Overview:
 * Stores and retrieves large F13 SVG strings and aligned 1024×1024 PNG photo
 * data URLs in browser IndexedDB (`cohost-studio-assets`) so multi-megabyte
 * product overlays survive page reloads and work offline during live demos
 * without hitting localStorage's ~5 MB quota.
 *
 * Live Show Use Cases:
 * - Persisting every F13 `photo:true` drawing + aligned photo locally for instant
 *   zero-latency reload even if venue Wi-Fi drops mid-show.
 *
 * Inputs / Outputs:
 * - `saveProductAssets(productId, assets)`: persists `{ svgs, generatedPhotoDataUrl }`.
 * - `loadAllProductAssets()`: returns a map keyed by `productId`.
 * - `deleteProductAssets(productId)`: removes cached assets for one product.
 *
 * Partners Used:
 * - F13 Espresso (caches F13 SVG + aligned photo output locally).
 */

import { APP_CONFIG } from '../config';
import { logFunctionCall } from '../logger';

export interface CachedProductAssets {
  productId: string;
  svgs: Record<string, string | undefined>;
  generatedPhotoDataUrl?: string;
  updatedAt: number;
}

/**
 * Open the IndexedDB database, creating the object store on first run.
 *
 * @returns Promise resolving to the `IDBDatabase` instance or `null` if unavailable.
 */
function openAssetDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(
        APP_CONFIG.indexedDb.dbName,
        APP_CONFIG.indexedDb.version
      );
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(APP_CONFIG.indexedDb.storeName)) {
          db.createObjectStore(APP_CONFIG.indexedDb.storeName, { keyPath: 'productId' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

/**
 * Persist a product's sanitized SVGs and aligned photo data URL in IndexedDB.
 *
 * @param productId - Unique product identifier.
 * @param svgs - Language-keyed SVG markup map.
 * @param generatedPhotoDataUrl - Optional aligned photo data URL or asset path.
 */
export async function saveProductAssets(
  productId: string,
  svgs: Record<string, string | undefined>,
  generatedPhotoDataUrl?: string
): Promise<void> {
  if (!APP_CONFIG.featureToggles.indexedDbCacheEnabled) return;
  logFunctionCall('assetCache.saveProductAssets', {
    productId,
    langCount: Object.keys(svgs).length,
    hasPhoto: Boolean(generatedPhotoDataUrl),
  });
  const db = await openAssetDb();
  if (!db) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(APP_CONFIG.indexedDb.storeName, 'readwrite');
      const store = tx.objectStore(APP_CONFIG.indexedDb.storeName);
      const record: CachedProductAssets = {
        productId,
        svgs,
        generatedPhotoDataUrl,
        updatedAt: Date.now(),
      };
      store.put(record);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

/**
 * Load all cached product SVGs and aligned photos from IndexedDB.
 *
 * @returns Record mapping `productId` -> `CachedProductAssets`.
 */
export async function loadAllProductAssets(): Promise<Record<string, CachedProductAssets>> {
  if (!APP_CONFIG.featureToggles.indexedDbCacheEnabled) return {};
  logFunctionCall('assetCache.loadAllProductAssets');
  const db = await openAssetDb();
  if (!db) return {};

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(APP_CONFIG.indexedDb.storeName, 'readonly');
      const store = tx.objectStore(APP_CONFIG.indexedDb.storeName);
      const req = store.getAll();
      req.onsuccess = () => {
        const list = (req.result as CachedProductAssets[] | undefined) ?? [];
        const map: Record<string, CachedProductAssets> = {};
        for (const item of list) {
          if (item && item.productId) {
            map[item.productId] = item;
          }
        }
        db.close();
        resolve(map);
      };
      req.onerror = () => {
        db.close();
        resolve({});
      };
    } catch {
      db.close();
      resolve({});
    }
  });
}
