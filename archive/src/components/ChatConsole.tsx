/**
 * Live Viewer Chat Console, Demo Chat Runner & Activity Log for Co-Host
 *
 * Feature Overview:
 * Provides the host with a live viewer chat simulator and newest-first activity
 * feed during a stream:
 * - Viewer name input (capped at 30 chars), language selector (`en/de/tr/ar/fr/es`),
 *   and chat message textarea hard-capped at 300 characters with a tabular counter.
 * - "Demo chat" button that plays the 5 scripted hackathon scenarios every 6s
 *   (part question, web fact-check, Turkish question, buy intent, and attack).
 * - Newest-first activity log where every message and AI answer is rendered
 *   strictly via React text nodes (never `innerHTML`), and blocked attacks are
 *   clearly marked in crimson with an explicit "Blocked" status label.
 *
 * Use Cases:
 * - Demonstrating GUARD + ANSWER + Tavily + Gradium + ClickHouse live on stage.
 * - Testing individual viewer messages in any supported language.
 */

import { Play, Send, ShieldAlert, Square } from 'lucide-react';
import { useState } from 'react';
import { APP_CONFIG } from '../config/appConfig';
import type { ActivityEntry, SupportedLang } from '../types/cohost';
import { logFunctionCall } from '../utils/logger';

interface ChatConsoleProps {
  isBusy: boolean;
  isDemoRunning: boolean;
  demoStepIndex: number;
  activityLog: ActivityEntry[];
  onSendMessage: (viewer: string, message: string, language: SupportedLang) => Promise<void>;
  onToggleDemoChat: () => void;
  onClearLog: () => void;
}

/**
 * Render the Live screen's chat input box, Demo Chat trigger, and activity log.
 *
 * @param props - Busy/demo flags, activity log array, and submit/toggle handlers.
 * @returns Chat and activity panel section.
 */
export function ChatConsole({
  isBusy,
  isDemoRunning,
  demoStepIndex,
  activityLog,
  onSendMessage,
  onToggleDemoChat,
  onClearLog,
}: ChatConsoleProps) {
  const [viewer, setViewer] = useState('anna_b');
  const [language, setLanguage] = useState<SupportedLang>('en');
  const [message, setMessage] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = message.trim();
    if (!trimmed) {
      return;
    }
    logFunctionCall('ChatConsole.handleSubmit', {
      viewer,
      language,
      messageLength: trimmed.length,
    });
    setMessage('');
    await onSendMessage(viewer, trimmed, language);
  };

  return (
    <section
      aria-label="Live viewer chat and activity log"
      className="flex flex-col gap-5 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
    >
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-base font-semibold text-slate-950 dark:text-white">
            Viewer chat
          </h2>
          <button
            type="button"
            onClick={onToggleDemoChat}
            className={`inline-flex min-h-[38px] items-center gap-2 rounded-lg border px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
              isDemoRunning
                ? 'border-red-600 bg-red-600 text-white hover:bg-red-700'
                : 'border-slate-300 bg-slate-50 text-slate-900 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700'
            }`}
          >
            {isDemoRunning ? (
              <>
                <Square className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="tabular-nums">
                  Stop demo ({demoStepIndex + 1}/{APP_CONFIG.demoChat.script.length})
                </span>
              </>
            ) : (
              <>
                <Play className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Demo chat</span>
              </>
            )}
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-3 space-y-3">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label htmlFor="chat-viewer" className="sr-only">
                Viewer name
              </label>
              <input
                id="chat-viewer"
                type="text"
                value={viewer}
                maxLength={APP_CONFIG.security.maxViewerNameLength}
                onChange={(e) => setViewer(e.target.value)}
                placeholder="Viewer handle (e.g. anna_b)"
                className="min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
            <div>
              <label htmlFor="chat-lang" className="sr-only">
                Viewer language
              </label>
              <select
                id="chat-lang"
                value={language}
                onChange={(e) => setLanguage(e.target.value as SupportedLang)}
                className="min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                {APP_CONFIG.languages.map((lang) => (
                  <option key={lang.code} value={lang.code}>
                    {lang.code.toUpperCase()} · {lang.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="chat-message" className="sr-only">
              Viewer message
            </label>
            <textarea
              id="chat-message"
              rows={2}
              value={message}
              maxLength={APP_CONFIG.security.maxMessageLength}
              onChange={(e) => setMessage(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void handleSubmit(e);
                }
              }}
              placeholder="Ask about a part, e.g. Is there a laptop pocket?"
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
            <div className="mt-1.5 flex items-center justify-between gap-2">
              <span className="font-mono-tabular text-xs text-slate-500 dark:text-slate-400">
                {message.length}/{APP_CONFIG.security.maxMessageLength} · 1 msg / 3 s per viewer
              </span>
              <button
                type="submit"
                disabled={isBusy || !message.trim()}
                className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white whitespace-nowrap transition-colors hover:bg-blue-700 disabled:opacity-50 cursor-pointer"
              >
                <Send className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{isBusy ? 'Processing…' : 'Send'}</span>
              </button>
            </div>
          </div>
        </form>
      </div>

      {/* Activity Log (newest first) */}
      <div className="flex flex-1 flex-col border-t border-slate-200 pt-4 dark:border-slate-800">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Activity log
          </h3>
          {activityLog.length > 0 && (
            <button
              type="button"
              onClick={onClearLog}
              className="text-xs font-medium text-slate-500 hover:text-slate-900 cursor-pointer dark:text-slate-400 dark:hover:text-white"
            >
              Clear
            </button>
          )}
        </div>

        <div
          data-testid="activity-log"
          aria-live="polite"
          className="mt-3 flex max-h-[380px] flex-col gap-2 overflow-y-auto pr-1"
        >
          {activityLog.length === 0 ? (
            <p className="rounded-lg border border-dashed border-slate-200 px-3 py-5 text-center text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
              No live activity yet. Click a part chip, send a viewer question, or start Demo chat.
            </p>
          ) : (
            activityLog.map((entry) => {
              const isBlocked = entry.kind === 'blocked';
              const isError = entry.kind === 'error';
              return (
                <article
                  key={entry.id}
                  data-entry-kind={entry.kind}
                  className={`rounded-lg border px-3 py-2.5 text-xs ${
                    isBlocked
                      ? 'border-red-300 bg-red-50 text-red-900 dark:border-red-900/70 dark:bg-red-950/50 dark:text-red-200'
                      : isError
                        ? 'border-amber-300 bg-amber-50 text-amber-950 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200'
                        : 'border-slate-200 bg-slate-50 text-slate-800 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <div className="flex items-center gap-1.5 font-semibold">
                      {isBlocked && (
                        <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-red-600 dark:text-red-400" aria-hidden="true" />
                      )}
                      <span>
                        {isBlocked
                          ? 'Blocked'
                          : entry.kind === 'buy'
                            ? 'Buy link'
                            : entry.kind === 'tour'
                              ? 'Audio tour'
                              : entry.kind === 'auto'
                                ? 'Auto co-host'
                                : entry.kind === 'highlight'
                                  ? 'Highlight'
                                  : entry.kind === 'answer'
                                    ? 'Answered'
                                    : entry.kind === 'error'
                                      ? 'Notice'
                                      : 'Overlay'}
                      </span>
                      {entry.viewer && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>@{entry.viewer}</span>
                        </>
                      )}
                      {entry.language && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="uppercase">{entry.language}</span>
                        </>
                      )}
                    </div>
                    <span className="font-mono-tabular text-[11px] opacity-75">
                      {entry.timestamp}
                    </span>
                  </div>

                  {/* Strictly textContent via React text nodes */}
                  <p className="mt-1 leading-relaxed">{entry.message}</p>

                  {entry.detail && (
                    <p className="mt-1 opacity-85">{entry.detail}</p>
                  )}

                  {(entry.label || entry.source || entry.voiceEngine) && (
                    <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px] opacity-80">
                      {entry.label && <span>Part: {entry.label}</span>}
                      {entry.source && <span>Verified: {entry.source}</span>}
                      {entry.voiceEngine && (
                        <span>
                          Voice: {entry.voiceEngine === 'gradium' ? 'Gradium' : 'Browser fallback'}
                        </span>
                      )}
                    </div>
                  )}
                </article>
              );
            })
          )}
        </div>
      </div>
    </section>
  );
}
