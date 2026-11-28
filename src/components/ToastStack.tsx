/**
 * Non-Blocking Error & Status Toast Stack for Co-Host
 *
 * Feature Overview:
 * Displays accessible, non-blocking toast notifications (`role="status"` /
 * `aria-live="polite"`) for F13 draw failures, Tavily search failures, Gemini
 * rate limits, or OBS sync confirmations—with an inline **Retry** button and
 * close button so the app never uses `window.alert()`.
 *
 * Use Cases:
 * - Giving hosts immediate recovery controls when an API call times out live.
 */

import { AlertCircle, CheckCircle2, Info, RotateCw, X } from 'lucide-react';
import type { ToastItem } from '../types/cohost';

interface ToastStackProps {
  toasts: ToastItem[];
  onDismiss: (id: string) => void;
}

/**
 * Render active non-blocking broadcast toasts in the top-right corner.
 *
 * @param props - Active toasts array and dismiss callback.
 * @returns Accessible toast stack overlay.
 */
export function ToastStack({ toasts, onDismiss }: ToastStackProps) {
  if (toasts.length === 0) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label="Notifications"
      className="pointer-events-none fixed top-4 right-4 z-50 flex w-full max-w-sm flex-col gap-2 px-4 sm:px-0"
    >
      {toasts.map((toast) => {
        const Icon =
          toast.tone === 'error'
            ? AlertCircle
            : toast.tone === 'success'
              ? CheckCircle2
              : Info;
        const accentText =
          toast.tone === 'error'
            ? 'text-[#FF4D5E]'
            : toast.tone === 'success'
              ? 'text-[#19E3C4]'
              : 'text-[#FFB020]';

        return (
          <div
            key={toast.id}
            data-testid="cohost-toast"
            className="cohost-glass-solid pointer-events-auto flex items-start gap-2.5 px-3.5 py-3 text-xs text-slate-100 shadow-2xl"
          >
            <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${accentText}`} aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <p className="leading-snug text-slate-100">{toast.message}</p>
              {toast.onRetry && (
                <button
                  type="button"
                  onClick={() => {
                    toast.onRetry?.();
                    onDismiss(toast.id);
                  }}
                  className="mt-2 inline-flex min-h-[32px] items-center gap-1.5 rounded-lg bg-[#19E3C4] px-2.5 py-1 text-[11px] font-bold text-slate-950 transition-opacity hover:opacity-90 cursor-pointer"
                >
                  <RotateCw className="h-3 w-3 shrink-0" aria-hidden="true" />
                  <span>{toast.retryLabel || 'Retry'}</span>
                </button>
              )}
            </div>
            <button
              type="button"
              aria-label="Dismiss notification"
              onClick={() => onDismiss(toast.id)}
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-white/10 hover:text-white cursor-pointer"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
