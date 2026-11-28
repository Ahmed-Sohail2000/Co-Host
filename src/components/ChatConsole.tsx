/**
 * Whatnot-Inspired Live Stream Chat, Gemini F13 Tool Trigger & Activity Feed
 *
 * Feature Overview:
 * Structured like a live-commerce seller chat rail (Whatnot reference):
 * - Header bar with "Live chat" title and one-click "Demo chat" runner.
 * - Live scrolling feed on top displaying newest viewer messages, Gemini
 *   answers, crimson "Blocked" moderation alerts, and indigo/amber
 *   "F13 Tool Call" trace cards showing exact `f13_draw_diagram(...)` calls.
 * - One-click "Draw cutaway with F13" quick-prompt button so hosts and judges
 *   can test Gemini Function Calling -> F13 diagram generation immediately.
 * - Bottom-anchored composer bar with viewer handle, language selector,
 *   300-character counter, and Send button.
 *
 * Use Cases:
 * - Running high-velocity live shopping Q&A with instant security moderation.
 * - Demonstrating Gemini Function Calling driving F13 vector diagrams live.
 */

import { Play, Send, ShieldAlert, Sparkles, Square, Wrench } from 'lucide-react';
import { useState } from 'react';
import { APP_CONFIG } from '../config/appConfig';
import type { ActivityEntry, SupportedLang } from '../types/cohost';
import { logFunctionCall } from '../utils/logger';

interface ChatConsoleProps {
  activeProductName: string;
  isBusy: boolean;
  isDemoRunning: boolean;
  demoStepIndex: number;
  activityLog: ActivityEntry[];
  onSendMessage: (viewer: string, message: string, language: SupportedLang) => Promise<void>;
  onToggleDemoChat: () => void;
  onClearLog: () => void;
}

const VIEWER_COLORS = [
  'text-blue-700 dark:text-blue-400',
  'text-emerald-700 dark:text-emerald-400',
  'text-violet-700 dark:text-violet-400',
  'text-amber-700 dark:text-amber-400',
  'text-rose-700 dark:text-rose-400',
];

/**
 * Deterministically pick a subtle handle color for a viewer username.
 *
 * @param viewer - Viewer handle string.
 * @returns Tailwind text color class pair.
 */
function pickViewerColor(viewer: string): string {
  let hash = 0;
  for (let i = 0; i < viewer.length; i += 1) {
    hash = (hash * 31 + viewer.charCodeAt(i)) % VIEWER_COLORS.length;
  }
  return VIEWER_COLORS[Math.abs(hash) % VIEWER_COLORS.length];
}

/**
 * Render the Whatnot-style Live Chat & Tool Call rail.
 *
 * @param props - Active product name, busy/demo flags, activity log, and handlers.
 * @returns Live chat column section.
 */
export function ChatConsole({
  activeProductName,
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

  const handleQuickF13ToolPrompt = async () => {
    const prompt = `Draw a labelled cutaway diagram of the ${activeProductName} showing key interior compartments`;
    logFunctionCall('ChatConsole.handleQuickF13ToolPrompt', {
      viewer,
      language,
      activeProductName,
    });
    await onSendMessage(viewer, prompt, language);
  };

  return (
    <section
      aria-label="Live viewer chat and activity log"
      className="flex h-full flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900"
    >
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-3 dark:border-slate-800">
        <div>
          <h2 className="font-display text-base font-semibold text-slate-950 dark:text-white">
            Live chat
          </h2>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Gemini tool calling · F13 · Tavily · Gradium
          </p>
        </div>
        <div className="flex items-center gap-2">
          {activityLog.length > 0 && (
            <button
              type="button"
              onClick={onClearLog}
              className="text-xs font-medium text-slate-500 hover:text-slate-900 cursor-pointer dark:text-slate-400 dark:hover:text-white"
            >
              Clear
            </button>
          )}
          <button
            type="button"
            onClick={onToggleDemoChat}
            className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
              isDemoRunning
                ? 'border-red-600 bg-red-600 text-white hover:bg-red-700'
                : 'border-slate-300 bg-slate-50 text-slate-900 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700'
            }`}
          >
            {isDemoRunning ? (
              <>
                <Square className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="tabular-nums">
                  Stop ({demoStepIndex + 1}/{APP_CONFIG.demoChat.script.length})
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
      </div>

      {/* Live Stream Feed (newest first, Whatnot-style high-contrast cards) */}
      <div
        data-testid="activity-log"
        aria-live="polite"
        className="flex min-h-[260px] max-h-[390px] flex-1 flex-col gap-2 overflow-y-auto px-4 py-3"
      >
        {activityLog.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 px-4 py-8 text-center dark:border-slate-800">
            <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
              Stream chat is ready
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Send a viewer question, run Demo chat, or trigger Gemini&apos;s F13 drawing tool below.
            </p>
          </div>
        ) : (
          activityLog.map((entry) => {
            const isBlocked = entry.kind === 'blocked';
            const isTool = entry.kind === 'f13_tool';
            const isError = entry.kind === 'error';
            return (
              <article
                key={entry.id}
                data-entry-kind={entry.kind}
                className={`rounded-xl border px-3 py-2.5 text-xs ${
                  isBlocked
                    ? 'border-red-300 bg-red-50 text-red-900 dark:border-red-900/70 dark:bg-red-950/50 dark:text-red-200'
                    : isTool
                      ? 'border-indigo-300 bg-indigo-50/80 text-indigo-950 dark:border-indigo-800 dark:bg-indigo-950/40 dark:text-indigo-100'
                      : isError
                        ? 'border-amber-300 bg-amber-50 text-amber-950 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200'
                        : 'border-slate-200 bg-slate-50 text-slate-800 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <div className="flex items-center gap-1.5 font-semibold">
                    {isBlocked && (
                      <ShieldAlert
                        className="h-3.5 w-3.5 shrink-0 text-red-600 dark:text-red-400"
                        aria-hidden="true"
                      />
                    )}
                    {isTool && (
                      <Wrench
                        className="h-3.5 w-3.5 shrink-0 text-indigo-600 dark:text-indigo-400"
                        aria-hidden="true"
                      />
                    )}
                    <span>
                      {isBlocked
                        ? 'Blocked'
                        : isTool
                          ? 'F13 Tool Call'
                          : entry.kind === 'buy'
                            ? 'Buy link'
                            : entry.kind === 'tour'
                              ? 'Audio tour'
                              : entry.kind === 'auto'
                                ? 'Auto co-host'
                                : entry.kind === 'highlight'
                                  ? 'Spotlight'
                                  : entry.kind === 'answer'
                                    ? 'Answered'
                                    : entry.kind === 'error'
                                      ? 'Notice'
                                      : 'Stream'}
                    </span>
                    {entry.viewer && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className={isBlocked ? '' : pickViewerColor(entry.viewer)}>
                          @{entry.viewer}
                        </span>
                      </>
                    )}
                    {entry.language && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="uppercase">{entry.language}</span>
                      </>
                    )}
                  </div>
                  <span className="font-mono-tabular text-[11px] opacity-70">
                    {entry.timestamp}
                  </span>
                </div>

                {/* Strictly textContent via React text nodes */}
                <p className="mt-1 leading-relaxed">{entry.message}</p>

                {entry.toolTrace && (
                  <p className="mt-1 rounded bg-slate-900/5 px-2 py-1 font-mono-tabular text-[11px] opacity-90 dark:bg-white/5">
                    {entry.toolTrace}
                  </p>
                )}

                {entry.detail && <p className="mt-1 opacity-85">{entry.detail}</p>}

                {(entry.label || entry.source || entry.voiceEngine) && (
                  <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px] opacity-80">
                    {entry.label && <span>Part: {entry.label}</span>}
                    {entry.source && <span>Verified: {entry.source}</span>}
                    {entry.voiceEngine && (
                      <span>
                        Voice: {entry.voiceEngine === 'gradium' ? 'Gradium' : 'Browser'}
                      </span>
                    )}
                  </div>
                )}
              </article>
            );
          })
        )}
      </div>

      {/* Bottom-Anchored Whatnot-Style Chat Composer */}
      <div className="border-t border-slate-200 bg-slate-50/90 p-3.5 dark:border-slate-800 dark:bg-slate-950/80">
        {/* One-click Gemini -> F13 Function Calling Trigger */}
        <button
          type="button"
          disabled={isBusy}
          data-testid="quick-f13-tool-btn"
          onClick={() => void handleQuickF13ToolPrompt()}
          className="mb-2.5 flex w-full items-center justify-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-800 transition-colors hover:bg-indigo-100 disabled:opacity-50 cursor-pointer dark:border-indigo-900 dark:bg-indigo-950/60 dark:text-indigo-200 dark:hover:bg-indigo-950"
        >
          <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>Ask Gemini to draw with F13 tool</span>
        </button>

        <form onSubmit={handleSubmit} className="space-y-2.5">
          <div className="grid grid-cols-3 gap-2">
            <div className="col-span-2">
              <label htmlFor="chat-viewer" className="sr-only">
                Viewer name
              </label>
              <input
                id="chat-viewer"
                type="text"
                value={viewer}
                maxLength={APP_CONFIG.security.maxViewerNameLength}
                onChange={(e) => setViewer(e.target.value)}
                placeholder="@viewer"
                className="min-h-[38px] w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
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
                className="min-h-[38px] w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              >
                {APP_CONFIG.languages.map((lang) => (
                  <option key={lang.code} value={lang.code}>
                    {lang.code.toUpperCase()}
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
              placeholder="Say something or ask to draw a diagram…"
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
            <div className="mt-1.5 flex items-center justify-between gap-2">
              <span className="font-mono-tabular text-[11px] text-slate-500 dark:text-slate-400">
                {message.length}/{APP_CONFIG.security.maxMessageLength} · 1 msg/3s
              </span>
              <button
                type="submit"
                disabled={isBusy || !message.trim()}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-amber-400 px-4 py-1.5 text-xs font-bold text-slate-950 whitespace-nowrap transition-colors hover:bg-amber-300 disabled:opacity-50 cursor-pointer"
              >
                <Send className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{isBusy ? 'Thinking…' : 'Send'}</span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </section>
  );
}
