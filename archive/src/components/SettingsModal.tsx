/**
 * Settings Modal for Local Co-Host Server URL, Partner Status Row, and Theme
 *
 * Feature Overview:
 * Lets the seller:
 * 1. Inspect a live Partner Status Row (`Gemini`, `F13`, `Tavily`, `Gradium`,
 *    `ClickHouse`) backed by harmless test calls on the server (`/api/partners/status`)
 *    and local server (`GET /api/state`), clearly indicating fallbacks such as
 *    `browser voice` or `memory` without EVER displaying secret key values.
 * 2. Configure and test the local server base URL (default `http://localhost:8013`).
 * 3. Toggle between Daylight and Broadcast Dark studio themes.
 * 4. Copy/view the OBS Browser Source URL (`<baseUrl>/web/overlay.html`, 1920x1080).
 *
 * Use Cases:
 * - Verifying which AI Studio secrets and local laptop services are live before
 *   going on air, with zero secrets exposed in the browser.
 * - Pointing Co-Host at a laptop running `ALLOW_ORIGIN='*' ./start.sh`.
 */

import { CheckCircle2, Loader2, Moon, RefreshCw, Sun, X, XCircle } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { APP_CONFIG } from '../config/appConfig';
import { validateServerBaseUrl } from '../services/chatSecurity';
import { checkServerConnection } from '../services/localServerClient';
import { fetchPartnerStatus } from '../services/partnerApiClient';
import type { CoHostSettings, PartnerHealthItem, PartnerStatusReport } from '../types/cohost';
import { logFunctionCall } from '../utils/logger';

interface SettingsModalProps {
  isOpen: boolean;
  settings: CoHostSettings;
  onClose: () => void;
  onSave: (next: CoHostSettings) => void;
}

interface PartnerRowEntry {
  key: keyof PartnerStatusReport;
  label: string;
  item: PartnerHealthItem;
}

/**
 * Format a compact status note for fallback modes (e.g. `browser voice` or `memory`).
 *
 * @param key - Partner key.
 * @param item - Live health item.
 * @returns Short parenthetical note when in a named fallback mode, otherwise empty.
 */
function formatModeSuffix(key: keyof PartnerStatusReport, item: PartnerHealthItem): string {
  if (item.ok) {
    return '';
  }
  if (key === 'gradium') {
    return `(${item.mode || 'browser voice'})`;
  }
  if (key === 'clickhouse') {
    return `(${item.mode || 'memory'})`;
  }
  return '';
}

/**
 * Modal dialog for partner health checks, local Co-Host server URL, and theme.
 *
 * @param props - Open state, current settings, close and save callbacks.
 * @returns Dialog overlay when open, otherwise null.
 */
export function SettingsModal({ isOpen, settings, onClose, onSave }: SettingsModalProps) {
  const [urlInput, setUrlInput] = useState(settings.serverBaseUrl);
  const [theme, setTheme] = useState<'light' | 'dark'>(settings.theme);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<{
    status: 'idle' | 'testing' | 'ok' | 'fail';
    detail: string;
  }>({ status: 'idle', detail: '' });
  const [partnerStatus, setPartnerStatus] = useState<PartnerStatusReport | null>(null);
  const [isCheckingPartners, setIsCheckingPartners] = useState(false);

  /**
   * Run harmless live connectivity probes for all 5 partners.
   *
   * @param targetUrl - Local server base URL to probe for F13 / OBS.
   */
  const runPartnerChecks = useCallback(async (targetUrl: string) => {
    logFunctionCall('SettingsModal.runPartnerChecks', { targetUrl });
    setIsCheckingPartners(true);
    try {
      const report = await fetchPartnerStatus(targetUrl);
      setPartnerStatus(report);
    } finally {
      setIsCheckingPartners(false);
    }
  }, []);

  useEffect(() => {
    if (isOpen) {
      setUrlInput(settings.serverBaseUrl);
      setTheme(settings.theme);
      setErrorMsg(null);
      setTestResult({ status: 'idle', detail: '' });
      void runPartnerChecks(settings.serverBaseUrl);
    }
  }, [isOpen, settings, runPartnerChecks]);

  if (!isOpen) {
    return null;
  }

  const handleTest = async () => {
    logFunctionCall('SettingsModal.handleTest', { urlInput });
    setErrorMsg(null);
    let normalized: string;
    try {
      normalized = validateServerBaseUrl(urlInput);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Invalid URL');
      return;
    }

    setTestResult({ status: 'testing', detail: 'Checking /api/state…' });
    const [res] = await Promise.all([
      checkServerConnection(normalized),
      runPartnerChecks(normalized),
    ]);
    if (res.reachable) {
      setTestResult({
        status: 'ok',
        detail: `Connected to ${normalized} (overlay state v${res.version ?? 0}).`,
      });
    } else {
      setTestResult({
        status: 'fail',
        detail: `Could not reach ${normalized} (${res.error ?? 'offline'}). Start ALLOW_ORIGIN='*' ./start.sh on your laptop.`,
      });
    }
  };

  const handleRecheckPartners = () => {
    logFunctionCall('SettingsModal.handleRecheckPartners', { urlInput });
    let normalized = settings.serverBaseUrl;
    try {
      normalized = validateServerBaseUrl(urlInput);
      setErrorMsg(null);
    } catch {
      // Keep saved valid URL if input is mid-edit.
    }
    void runPartnerChecks(normalized);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    logFunctionCall('SettingsModal.handleSubmit', { urlInput, theme });
    try {
      const normalized = validateServerBaseUrl(urlInput);
      onSave({ serverBaseUrl: normalized, theme });
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Invalid server URL');
    }
  };

  const cleanPreviewUrl =
    urlInput.trim().replace(/\/+$/, '') || APP_CONFIG.localServer.defaultBaseUrl;

  const partnerRows: PartnerRowEntry[] = partnerStatus
    ? [
        { key: 'gemini', label: 'Gemini', item: partnerStatus.gemini },
        { key: 'f13', label: 'F13', item: partnerStatus.f13 },
        { key: 'tavily', label: 'Tavily', item: partnerStatus.tavily },
        { key: 'gradium', label: 'Gradium', item: partnerStatus.gradium },
        { key: 'clickhouse', label: 'ClickHouse', item: partnerStatus.clickhouse },
      ]
    : [];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-xs"
    >
      <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-xl border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between border-b border-slate-200 pb-4 dark:border-slate-800">
          <h2
            id="settings-modal-title"
            className="font-display text-lg font-semibold text-slate-950 dark:text-white"
          >
            Host panel settings
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 cursor-pointer dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-5">
          {/* Partner Status Row (harmless live test calls, never shows key values) */}
          <section
            aria-label="Partner connection status"
            data-testid="partner-status-section"
            className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 dark:border-slate-800 dark:bg-slate-950"
          >
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-slate-950 dark:text-white">
                  Partner status
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  Live server-side checks. Secret keys stay in AI Studio / local .env and are never shown.
                </p>
              </div>
              <button
                type="button"
                onClick={handleRecheckPartners}
                disabled={isCheckingPartners}
                data-testid="recheck-partners-btn"
                className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1 text-xs font-medium text-slate-800 whitespace-nowrap shrink-0 transition-colors hover:bg-slate-100 disabled:opacity-50 cursor-pointer dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                {isCheckingPartners ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>{isCheckingPartners ? 'Checking…' : 'Recheck'}</span>
              </button>
            </div>

            {isCheckingPartners && !partnerStatus ? (
              <div className="mt-3 flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                <span>Testing Gemini, F13, Tavily, Gradium, and ClickHouse…</span>
              </div>
            ) : (
              <ul
                data-testid="partner-status-row"
                className="mt-3 divide-y divide-slate-200 overflow-hidden rounded-md border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900"
              >
                {partnerRows.map(({ key, label, item }) => {
                  const suffix = formatModeSuffix(key, item);
                  return (
                    <li
                      key={key}
                      data-testid={`partner-status-${key}`}
                      className="flex flex-col gap-0.5 px-3 py-2 sm:flex-row sm:items-center sm:justify-between sm:gap-3"
                    >
                      <div className="flex shrink-0 items-center gap-1.5 text-xs font-semibold text-slate-950 dark:text-white">
                        <span>{label}</span>
                        <span
                          className={
                            item.ok
                              ? 'font-bold text-emerald-600 dark:text-emerald-400'
                              : 'font-bold text-amber-700 dark:text-amber-400'
                          }
                          aria-label={item.ok ? 'connected' : 'fallback or offline'}
                        >
                          {item.ok ? '✓' : '✗'}
                        </span>
                        {suffix && (
                          <span className="font-normal text-slate-600 dark:text-slate-400">
                            {suffix}
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] leading-snug text-slate-600 sm:text-right dark:text-slate-400">
                        {item.detail}
                      </p>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <div>
            <label
              htmlFor="local-server-url"
              className="block text-sm font-medium text-slate-900 dark:text-slate-100"
            >
              Local Co-Host server URL (F13 &amp; OBS overlay)
            </label>
            <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
              Runs on your streaming laptop for F13 drawings, saved cache, and the OBS Browser Source.
            </p>
            <div className="mt-2 flex flex-col gap-2 sm:flex-row">
              <input
                id="local-server-url"
                type="url"
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                placeholder={APP_CONFIG.localServer.defaultBaseUrl}
                className="font-mono-tabular min-h-[42px] flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
              <button
                type="button"
                onClick={handleTest}
                disabled={testResult.status === 'testing'}
                className="min-h-[42px] rounded-lg border border-slate-300 bg-slate-50 px-4 py-2 text-sm font-medium text-slate-900 whitespace-nowrap shrink-0 transition-colors hover:bg-slate-100 disabled:opacity-50 cursor-pointer dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
              >
                {testResult.status === 'testing' ? 'Testing…' : 'Test connection'}
              </button>
            </div>
            {errorMsg && (
              <p role="alert" className="mt-2 text-xs font-medium text-red-600 dark:text-red-400">
                {errorMsg}
              </p>
            )}
            {testResult.status === 'ok' && (
              <div className="mt-2 flex items-start gap-2 text-xs text-emerald-700 dark:text-emerald-400">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{testResult.detail}</span>
              </div>
            )}
            {testResult.status === 'fail' && (
              <div className="mt-2 flex items-start gap-2 text-xs text-amber-700 dark:text-amber-400">
                <XCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{testResult.detail}</span>
              </div>
            )}
          </div>

          <div className="border-t border-slate-200 pt-4 dark:border-slate-800">
            <span className="block text-sm font-medium text-slate-900 dark:text-slate-100">
              Studio appearance
            </span>
            <div className="mt-2 inline-flex rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => setTheme('light')}
                aria-pressed={theme === 'light'}
                className={`inline-flex min-h-[38px] items-center gap-2 rounded-md px-4 py-1.5 text-sm font-medium whitespace-nowrap transition-colors cursor-pointer ${
                  theme === 'light'
                    ? 'bg-white text-slate-950 shadow-xs dark:bg-slate-950 dark:text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                }`}
              >
                <Sun className="h-4 w-4" aria-hidden="true" />
                <span>Daylight</span>
              </button>
              <button
                type="button"
                onClick={() => setTheme('dark')}
                aria-pressed={theme === 'dark'}
                className={`inline-flex min-h-[38px] items-center gap-2 rounded-md px-4 py-1.5 text-sm font-medium whitespace-nowrap transition-colors cursor-pointer ${
                  theme === 'dark'
                    ? 'bg-white text-slate-950 shadow-xs dark:bg-slate-950 dark:text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                }`}
              >
                <Moon className="h-4 w-4" aria-hidden="true" />
                <span>Broadcast Dark</span>
              </button>
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
            <p className="font-medium text-slate-900 dark:text-slate-200">OBS Browser Source</p>
            <p className="mt-1">
              Add a 1920×1080 Browser Source pointing to{' '}
              <span className="font-mono-tabular text-slate-900 dark:text-slate-100">
                {cleanPreviewUrl}/web/overlay.html
              </span>{' '}
              with your laptop running{' '}
              <span className="font-mono-tabular text-slate-900 dark:text-slate-100">
                ALLOW_ORIGIN=&apos;*&apos; ./start.sh
              </span>
              .
            </p>
          </div>

          <div className="flex items-center justify-end gap-3 border-t border-slate-200 pt-4 dark:border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[40px] rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 cursor-pointer dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="min-h-[40px] rounded-lg bg-blue-600 px-5 py-2 text-sm font-semibold text-white transition-colors hover:bg-blue-700 cursor-pointer"
            >
              Save settings
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
