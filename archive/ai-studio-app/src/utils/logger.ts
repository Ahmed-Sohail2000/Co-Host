/**
 * Backward-Compatible Re-Export Shim for Co-Host Studio Logger
 *
 * Feature Overview:
 * Re-exports structured logging helpers from `src/logger.ts` so every module
 * shares one log-level switch, binary stripping, and viewer-masking pipeline.
 *
 * Live Show Use Cases:
 * - Keeping existing `../utils/logger` imports cleanly routed to `src/logger.ts`.
 *
 * Inputs / Outputs:
 * - Re-exports `stripInlineData`, `maskViewerName`, `logFunctionCall`, `logGenAiCall`.
 *
 * Partners Used:
 * - All partners via `src/logger.ts`.
 */

export {
  logFunctionCall,
  logGenAiCall,
  maskViewerName,
  stripInlineData,
} from '../logger.ts';
