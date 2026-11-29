/**
 * Root React Error Boundary for Co-Host
 *
 * Feature Overview:
 * Prevents blank white screens whenever an unexpected client-side error occurs
 * (for example, corrupted browser storage from an older build or a transient
 * browser API error). Displays a clean, high-contrast recovery card with
 * one-click reload and local cache reset controls.
 *
 * Use Cases:
 * - Protecting the live broadcast workspace from ever rendering a blank white page.
 * - Giving sellers a one-click way to clear stale browser storage and recover.
 */

import { Component, type ErrorInfo, type ReactNode } from 'react';
import { APP_CONFIG } from '../config/appConfig';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

/**
 * Class-based React Error Boundary that catches render and lifecycle exceptions.
 */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  /**
   * Capture a thrown error into component state so fallback UI can render.
   *
   * @param error - Thrown runtime error.
   * @returns Updated boundary state.
   */
  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || 'Unexpected rendering error.',
    };
  }

  /**
   * Log caught error details for troubleshooting.
   *
   * @param error - Thrown error instance.
   * @param info - React component stack trace.
   */
  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('[CoHost][ErrorBoundary]', error, info.componentStack);
  }

  /**
   * Clear persisted Co-Host browser storage keys and reload cleanly.
   */
  handleResetAndReload = (): void => {
    try {
      window.localStorage.removeItem(APP_CONFIG.storageKeys.products);
      window.localStorage.removeItem(APP_CONFIG.storageKeys.settings);
    } catch {
      // Ignore storage access restrictions.
    }
    window.location.reload();
  };

  /**
   * Perform a standard page reload without clearing saved products.
   */
  handleReload = (): void => {
    window.location.reload();
  };

  render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="flex min-h-screen w-full items-center justify-center bg-[#F6F8FB] p-6 text-slate-900 dark:bg-[#07090E] dark:text-slate-100">
        <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-lg dark:border-white/12 dark:bg-[#0F141E]">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-teal-600 font-display text-sm font-bold text-white">
              CH
            </div>
            <div>
              <h1 className="font-display text-base font-bold">Co-Host recovered from a display error</h1>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Your studio interface hit an unexpected state while rendering.
              </p>
            </div>
          </div>

          <p className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 font-mono text-xs text-rose-800 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-200">
            {this.state.errorMessage}
          </p>

          <div className="mt-5 flex items-center gap-2">
            <button
              type="button"
              onClick={this.handleReload}
              className="flex-1 rounded-xl bg-teal-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-teal-700 cursor-pointer"
            >
              Reload Studio
            </button>
            <button
              type="button"
              onClick={this.handleResetAndReload}
              className="flex-1 rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-white/15 dark:bg-white/5 dark:text-slate-200 dark:hover:bg-white/10 cursor-pointer"
            >
              Reset Cache &amp; Reload
            </button>
          </div>
        </div>
      </div>
    );
  }
}
