/**
 * Backward-Compatible Re-Export Shim for Co-Host Studio Configuration
 *
 * Feature Overview:
 * Re-exports all configuration constants from `src/config.ts` so every module
 * reads from one single source of truth without duplicate definitions.
 *
 * Live Show Use Cases:
 * - Preserving clean import paths across server routes, UI components, and tests.
 *
 * Inputs / Outputs:
 * - Re-exports `APP_CONFIG`, `F13_ALL_LANGUAGES`, `PRODUCT_ZONE_PRESETS`, and `LogLevel`.
 *
 * Partners Used:
 * - All partners via `src/config.ts`.
 */

export {
  APP_CONFIG,
  F13_ALL_LANGUAGES,
  PRODUCT_ZONE_PRESETS,
  type LogLevel,
  type ProductZonePreset,
  type ProductZonePresetId,
} from '../config.ts';
