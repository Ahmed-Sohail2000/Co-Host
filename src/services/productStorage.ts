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
 * Load stored products from `localStorage`, falling back to the 3 seeded
 * products when no valid catalog exists yet.
 *
 * @returns Array of `Product` entries.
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
    return parsed as Product[];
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
    const theme = parsed.theme === 'dark' ? 'dark' : 'light';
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

    return {
      serverBaseUrl,
      theme,
      showChat,
      stageAspect,
      autoLevel,
      obsWsUrl,
      obsOverlaySourceName,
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
  });
  try {
    window.localStorage.setItem(APP_CONFIG.storageKeys.settings, JSON.stringify(settings));
  } catch (error) {
    console.warn('[CoHost] Could not persist settings to localStorage:', error);
  }
}
