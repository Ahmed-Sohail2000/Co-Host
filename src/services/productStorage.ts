/**
 * LocalStorage Persistence for Co-Host Products and Settings
 *
 * Feature Overview:
 * Manages safe reading and writing of the seller's product catalog (names,
 * prices, facts, buy links, uploaded photos, and per-language F13 SVGs) and
 * user preferences (Local Server Base URL and theme) in browser `localStorage`.
 * Gracefully seeds the three default products when storage is empty or corrupt.
 *
 * Use Cases:
 * - Persisting seller edits to facts, prices, and generated F13 overlays across
 *   page reloads and OBS dock restarts.
 * - Restoring the configured local server URL (`http://localhost:8013`).
 */

import { APP_CONFIG } from '../config/appConfig';
import { createSeedProducts } from '../data/seedProducts';
import type { CoHostSettings, Product } from '../types/cohost';
import { logFunctionCall } from '../utils/logger';
import { validateServerBaseUrl } from './chatSecurity';

/**
 * Normalize a single parsed storage entry into a valid `Product` object so
 * legacy or partially-saved localStorage items never crash rendering.
 *
 * @param raw - Unknown parsed JSON entry.
 * @param index - Array index used for fallback IDs.
 * @returns Validated `Product` or `null` if completely unusable.
 */
function normalizeStoredProduct(raw: unknown, index: number): Product | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const id = typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : `product-${index + 1}`;
  const name = typeof obj.name === 'string' && obj.name.trim() ? obj.name.trim() : 'Untitled product';
  const price = typeof obj.price === 'string' && obj.price.trim() ? obj.price.trim() : '€0';
  const buyLink = typeof obj.buyLink === 'string' ? obj.buyLink : '';

  const facts: string[] = Array.isArray(obj.facts)
    ? obj.facts.filter((f): f is string => typeof f === 'string' && f.trim().length > 0)
    : typeof obj.facts === 'string' && obj.facts.trim()
      ? [obj.facts.trim()]
      : [];

  const svgs: Record<string, string | undefined> = {};
  if (obj.svgs && typeof obj.svgs === 'object' && !Array.isArray(obj.svgs)) {
    for (const [langKey, svgVal] of Object.entries(obj.svgs as Record<string, unknown>)) {
      if (typeof svgVal === 'string' && svgVal.trim()) {
        svgs[langKey] = svgVal;
      }
    }
  }

  const drawStatus =
    obj.drawStatus === 'ready' ||
    obj.drawStatus === 'drawing' ||
    obj.drawStatus === 'failed' ||
    obj.drawStatus === 'none'
      ? obj.drawStatus
      : Object.keys(svgs).length > 0
        ? 'ready'
        : 'none';

  return {
    id,
    name,
    price,
    buyLink,
    facts,
    sku: typeof obj.sku === 'string' ? obj.sku : undefined,
    stockQty: typeof obj.stockQty === 'number' && Number.isFinite(obj.stockQty) ? obj.stockQty : undefined,
    category: typeof obj.category === 'string' ? obj.category : undefined,
    photoDataUrl: typeof obj.photoDataUrl === 'string' ? obj.photoDataUrl : undefined,
    generatedPhotoDataUrl:
      typeof obj.generatedPhotoDataUrl === 'string' && obj.generatedPhotoDataUrl.trim()
        ? obj.generatedPhotoDataUrl
        : id === 'bag'
          ? '/assets/backpack_studio_photo.jpg'
          : undefined,
    curatedPrompt: typeof obj.curatedPrompt === 'string' ? obj.curatedPrompt : undefined,
    webSources: Array.isArray(obj.webSources)
      ? obj.webSources.filter((s): s is string => typeof s === 'string')
      : undefined,
    svgId: typeof obj.svgId === 'string' ? obj.svgId : undefined,
    drawStatus,
    svgs,
  };
}

/**
 * Load stored products from `localStorage`, falling back to the 3 seeded
 * products when no valid catalog exists yet.
 *
 * @returns Array of normalized `Product` entries.
 */
export function loadProducts(): Product[] {
  logFunctionCall('loadProducts');
  try {
    const raw = window.localStorage.getItem(APP_CONFIG.storageKeys.products);
    if (!raw) {
      const seeded = createSeedProducts();
      saveProducts(seeded);
      return seeded;
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) {
      const seeded = createSeedProducts();
      saveProducts(seeded);
      return seeded;
    }
    const normalized = parsed
      .map((item, idx) => normalizeStoredProduct(item, idx))
      .filter((item): item is Product => item !== null);
    if (normalized.length === 0) {
      const seeded = createSeedProducts();
      saveProducts(seeded);
      return seeded;
    }
    return normalized;
  } catch {
    return createSeedProducts();
  }
}

/**
 * Persist the current product catalog into `localStorage`.
 *
 * @param products - Updated product array to save.
 */
export function saveProducts(products: Product[]): void {
  logFunctionCall('saveProducts', { count: products.length });
  try {
    window.localStorage.setItem(APP_CONFIG.storageKeys.products, JSON.stringify(products));
  } catch (error) {
    console.warn('[CoHost] Could not persist products to localStorage:', error);
  }
}

/**
 * Load Co-Host settings (local server URL and theme) from `localStorage`.
 *
 * @returns Validated `CoHostSettings`.
 */
export function loadSettings(): CoHostSettings {
  logFunctionCall('loadSettings');
  const defaults: CoHostSettings = {
    serverBaseUrl: APP_CONFIG.localServer.defaultBaseUrl,
    theme: APP_CONFIG.defaultTheme,
    showChat: true,
    stageAspect: 'vertical',
    autoLevel: 'assist',
    obsWsUrl: APP_CONFIG.obsWebSocket.defaultUrl,
    obsOverlaySourceName: APP_CONFIG.obsWebSocket.defaultOverlaySourceName,
    f13DefaultLanguage: 'en',
    f13DefaultKind: 'diagram',
    f13IncludeLabels: true,
    f13PhotoMode: true,
    f13AnimateBuild: true,
    f13GeminiCurator: true,
  };
  try {
    const raw = window.localStorage.getItem(APP_CONFIG.storageKeys.settings);
    if (!raw) {
      return defaults;
    }
    const parsed = JSON.parse(raw) as Partial<CoHostSettings>;
    let serverBaseUrl = defaults.serverBaseUrl;
    if (typeof parsed.serverBaseUrl === 'string') {
      try {
        serverBaseUrl = validateServerBaseUrl(parsed.serverBaseUrl);
      } catch {
        serverBaseUrl = defaults.serverBaseUrl;
      }
    }
    const theme = parsed.theme === 'light' ? 'light' : 'dark';
    const showChat = parsed.showChat === false ? false : true;
    const stageAspect = parsed.stageAspect === 'landscape' ? 'landscape' : 'vertical';
    const autoLevel =
      parsed.autoLevel === 'off' || parsed.autoLevel === 'auto' ? parsed.autoLevel : 'assist';
    const obsWsUrl =
      typeof parsed.obsWsUrl === 'string' && /^wss?:\/\//i.test(parsed.obsWsUrl.trim())
        ? parsed.obsWsUrl.trim()
        : defaults.obsWsUrl;
    const obsOverlaySourceName =
      typeof parsed.obsOverlaySourceName === 'string' && parsed.obsOverlaySourceName.trim()
        ? parsed.obsOverlaySourceName.trim().slice(0, 80)
        : defaults.obsOverlaySourceName;
    const f13DefaultLanguage =
      typeof parsed.f13DefaultLanguage === 'string' &&
      APP_CONFIG.f13Languages.some((l) => l.code === parsed.f13DefaultLanguage)
        ? parsed.f13DefaultLanguage
        : 'en';
    const f13DefaultKind =
      parsed.f13DefaultKind === 'drawing' ||
      parsed.f13DefaultKind === 'chart' ||
      parsed.f13DefaultKind === 'map'
        ? parsed.f13DefaultKind
        : 'diagram';
    const f13IncludeLabels = parsed.f13IncludeLabels === false ? false : true;
    const f13PhotoMode = parsed.f13PhotoMode === false ? false : true;
    const f13AnimateBuild = parsed.f13AnimateBuild === false ? false : true;
    const f13GeminiCurator = parsed.f13GeminiCurator === false ? false : true;

    return {
      serverBaseUrl,
      theme,
      showChat,
      stageAspect,
      autoLevel,
      obsWsUrl,
      obsOverlaySourceName,
      f13DefaultLanguage,
      f13DefaultKind,
      f13IncludeLabels,
      f13PhotoMode,
      f13AnimateBuild,
      f13GeminiCurator,
    };
  } catch {
    return defaults;
  }
}

/**
 * Persist Co-Host settings into `localStorage`.
 *
 * @param settings - Updated `CoHostSettings`.
 */
export function saveSettings(settings: CoHostSettings): void {
  logFunctionCall('saveSettings', {
    serverBaseUrl: settings.serverBaseUrl,
    theme: settings.theme,
    stageAspect: settings.stageAspect ?? 'vertical',
    autoLevel: settings.autoLevel ?? 'assist',
    f13DefaultLanguage: settings.f13DefaultLanguage ?? 'en',
    f13DefaultKind: settings.f13DefaultKind ?? 'diagram',
    f13PhotoMode: Boolean(settings.f13PhotoMode),
  });
  try {
    window.localStorage.setItem(APP_CONFIG.storageKeys.settings, JSON.stringify(settings));
  } catch (error) {
    console.warn('[CoHost] Could not persist settings to localStorage:', error);
  }
}
