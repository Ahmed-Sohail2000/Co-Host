/**
 * Live Chat Column (320px Left Rail on Desktop, Stacked on Mobile)
 *
 * Feature Overview:
 * Renders the unified live-shopping viewer chat stream in Daylight Light Mode
 * (with Studio Dark Mode parity) and three pluggable source adapters:
 * - `demo` (default): Scripted realistic multi-language messages with Play / Next.
 * - `paste`: Fast manual viewer message composer for live testing.
 * - `youtube`: Polls YouTube Live Chat API via `/api/partners/youtube-chat`.
 *
 * Use Cases:
 * - Reviewing, filtering, pinning, and answering viewer chat without leaving Live.
 */

import {
  Ban,
  Check,
  Instagram,
  MessageSquarePlus,
  Pin,
  Play,
  Send,
  ShieldAlert,
  Sparkles,
  Square,
  Tv,
  Youtube,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { APP_CONFIG } from '../config/appConfig';
import { selectVisibleChatMessages } from '../services/chatQueueLogic';
import { pollYouTubeChatClient } from '../services/partnerApiClient';
import type {
  ChatFilter,
  ChatPlatform,
  ChatRole,
  ChatSourceMode,
  LiveChatMessage,
  SupportedLang,
} from '../types/cohost';
import { logFunctionCall } from '../utils/logger';

interface LiveChatColumnProps {
  messages: LiveChatMessage[];
  selectedMessageId: string | null;
  isDemoRunning: boolean;
  isEvaluating: boolean;
  activeLang: SupportedLang;
  onSelectMessage: (msg: LiveChatMessage) => void;
  onQuickAnswer: (msg: LiveChatMessage) => void;
  onPinChatToStream: (msg: LiveChatMessage) => void;
  onIgnoreMessage: (msgId: string) => void;
  onSubmitIncoming: (payload: {
    user: string;
    text: string;
    language: SupportedLang;
    platform: ChatPlatform;
    role: ChatRole;
  }) => Promise<void>;
  onToggleDemo: () => void;
  onSendNextDemo: () => void;
}

/**
 * Render platform icon matching the message's origin source.
 */
function PlatformBadgeIcon({ platform }: { platform: ChatPlatform }) {
  if (platform === 'youtube') {
    return <Youtube className="h-3.5 w-3.5 shrink-0 text-rose-600 dark:text-[#FF4D5E]" aria-label="YouTube" />;
  }
  if (platform === 'instagram') {
    return <Instagram className="h-3.5 w-3.5 shrink-0 text-pink-600 dark:text-pink-400" aria-label="Instagram" />;
  }
  if (platform === 'whatnot') {
    return <Tv className="h-3.5 w-3.5 shrink-0 text-teal-600 dark:text-[#19E3C4]" aria-label="Live stream" />;
  }
  return <MessageSquarePlus className="h-3.5 w-3.5 shrink-0 text-slate-500 dark:text-slate-400" aria-label="Manual" />;
}

/**
 * Render the 320px Live Chat Column with source adapters, filters, and hover controls.
 *
 * @param props - Message list, selection, demo runner state, and action callbacks.
 * @returns Daylight/Dark chat column.
 */
export function LiveChatColumn({
  messages,
  selectedMessageId,
  isDemoRunning,
  isEvaluating,
  activeLang,
  onSelectMessage,
  onQuickAnswer,
  onPinChatToStream,
  onIgnoreMessage,
  onSubmitIncoming,
  onToggleDemo,
  onSendNextDemo,
}: LiveChatColumnProps) {
  const [sourceMode, setSourceMode] = useState<ChatSourceMode>('demo');
  const [filter, setFilter] = useState<ChatFilter>('all');

  const [pasteUser, setPasteUser] = useState('mila_k');
  const [pasteText, setPasteText] = useState('');
  const [pasteLang, setPasteLang] = useState<SupportedLang>(activeLang);

  const [ytVideoId, setYtVideoId] = useState('');
  const [ytPolling, setYtPolling] = useState(false);
  const [ytStatus, setYtStatus] = useState<string | null>(null);
  const [ytConfigured, setYtConfigured] = useState<boolean | null>(null);
  const ytPageTokenRef = useRef<string | null>(null);
  const ytSeenIdsRef = useRef<Set<string>>(new Set());
  const ytTimerRef = useRef<number | null>(null);
  const logEndRef = useRef<HTMLDivElement | null>(null);

  const visibleMessages = selectVisibleChatMessages(messages, filter);
  const questionCount = messages.filter((m) => m.isQuestion && m.status !== 'blocked' && m.status !== 'ignored').length;
  const blockedCount = messages.filter((m) => m.status === 'blocked').length;

  useEffect(() => {
    logEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [visibleMessages.length]);

  useEffect(() => {
    if (sourceMode !== 'youtube') {
      if (ytTimerRef.current) {
        window.clearTimeout(ytTimerRef.current);
        ytTimerRef.current = null;
      }
      setYtPolling(false);
      return;
    }
    if (ytConfigured === null) {
      void pollYouTubeChatClient({})
        .then((res) => {
          setYtConfigured(res.configured);
          if (!res.configured) {
            setYtStatus('Add YOUTUBE_API_KEY in secrets to connect YouTube Live Chat.');
          }
        })
        .catch(() => {
          setYtConfigured(false);
        });
    }
  }, [sourceMode, ytConfigured]);

  useEffect(() => {
    return () => {
      if (ytTimerRef.current) {
        window.clearTimeout(ytTimerRef.current);
      }
    };
  }, []);

  const scheduleYouTubePoll = async (videoInput: string) => {
    logFunctionCall('LiveChatColumn.scheduleYouTubePoll', { hasVideo: Boolean(videoInput) });
    try {
      const res = await pollYouTubeChatClient({
        videoId: videoInput,
        pageToken: ytPageTokenRef.current,
      });
      setYtConfigured(res.configured);
      if (!res.configured || res.error) {
        setYtStatus(res.error || 'Add YOUTUBE_API_KEY in secrets.');
        setYtPolling(false);
        return;
      }
      ytPageTokenRef.current = res.nextPageToken;
      setYtStatus(`Connected · polling every ${(res.pollingIntervalMillis / 1000).toFixed(1)}s`);

      for (const item of res.messages) {
        if (ytSeenIdsRef.current.has(item.id)) continue;
        ytSeenIdsRef.current.add(item.id);
        await onSubmitIncoming({
          user: item.user,
          text: item.text,
          language: activeLang,
          platform: 'youtube',
          role: item.role,
        });
      }

      ytTimerRef.current = window.setTimeout(() => {
        void scheduleYouTubePoll(videoInput);
      }, res.pollingIntervalMillis);
    } catch (err) {
      setYtStatus(err instanceof Error ? err.message : 'YouTube poll error.');
      setYtPolling(false);
    }
  };

  const handleToggleYouTubePoll = () => {
    if (ytPolling) {
      if (ytTimerRef.current) {
        window.clearTimeout(ytTimerRef.current);
        ytTimerRef.current = null;
      }
      setYtPolling(false);
      setYtStatus('YouTube polling paused.');
      return;
    }
    if (!ytVideoId.trim()) {
      setYtStatus('Paste a YouTube Live video URL or 11-character ID.');
      return;
    }
    ytPageTokenRef.current = null;
    setYtPolling(true);
    void scheduleYouTubePoll(ytVideoId.trim());
  };

  const handlePasteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = pasteText.trim();
    if (!cleaned) return;
    logFunctionCall('LiveChatColumn.handlePasteSubmit', { user: pasteUser, length: cleaned.length });
    setPasteText('');
    await onSubmitIncoming({
      user: pasteUser.trim() || 'viewer',
      text: cleaned,
      language: pasteLang,
      platform: 'manual',
      role: 'viewer',
    });
  };

  const statusMeta = (status: LiveChatMessage['status']) => {
    switch (status) {
      case 'answered':
        return { label: 'answered', cls: 'text-teal-700 dark:text-[#19E3C4]' };
      case 'needs_seller':
        return { label: 'needs seller', cls: 'text-amber-700 dark:text-[#FFB020]' };
      case 'blocked':
        return { label: 'blocked', cls: 'text-rose-600 dark:text-[#FF4D5E]' };
      default:
        return { label: 'queued', cls: 'text-slate-500 dark:text-slate-400' };
    }
  };

  const roleStyle = (role: ChatRole) => {
    switch (role) {
      case 'seller':
        return 'text-amber-700 dark:text-[#FFB020] font-bold';
      case 'moderator':
        return 'text-[#5B6CFF] dark:text-[#8F9BFF] font-semibold';
      case 'first_time':
        return 'text-slate-900 dark:text-[#F4F6FA] font-semibold border border-teal-500/50 dark:border-[#19E3C4]/60 rounded px-1.5 py-0.5';
      default:
        return 'text-slate-800 dark:text-[#F4F6FA] font-semibold';
    }
  };

  return (
    <section
      aria-label="Live viewer chat"
      data-testid="live-chat-column"
      className="cohost-glass flex h-full min-h-[420px] flex-col overflow-hidden"
    >
      {/* Header + Source Mode Switcher */}
      <div className="border-b border-slate-200/90 px-3.5 py-3 dark:border-white/10">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display text-sm font-bold text-slate-900 dark:text-white">Live Chat</h2>
          <div
            role="group"
            aria-label="Chat source mode"
            className="flex items-center rounded-xl border border-slate-200 bg-slate-100/90 p-0.5 text-[11px] dark:border-white/10 dark:bg-black/40"
          >
            {(['demo', 'paste', 'youtube'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                data-testid={`chat-source-${mode}`}
                aria-pressed={sourceMode === mode}
                onClick={() => setSourceMode(mode)}
                className={`min-h-[28px] rounded-lg px-2.5 font-medium capitalize transition-colors cursor-pointer ${
                  sourceMode === mode
                    ? 'bg-teal-600 font-bold text-white shadow-sm dark:bg-[#19E3C4] dark:text-slate-950'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                }`}
              >
                {mode}
              </button>
            ))}
          </div>
        </div>

        {/* Filters: All / Questions / Blocked */}
        <div
          role="group"
          aria-label="Filter chat messages"
          className="mt-2.5 grid grid-cols-3 gap-1 rounded-xl border border-slate-200/90 bg-slate-100/80 p-1 text-xs dark:border-white/10 dark:bg-black/30"
        >
          {(
            [
              { id: 'all', label: `All (${messages.filter((m) => m.status !== 'ignored').length})` },
              { id: 'questions', label: `Questions (${questionCount})` },
              { id: 'blocked', label: `Blocked (${blockedCount})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              data-testid={`chat-filter-${tab.id}`}
              aria-pressed={filter === tab.id}
              onClick={() => setFilter(tab.id)}
              className={`min-h-[30px] rounded-lg px-2 text-[11px] font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                filter === tab.id
                  ? tab.id === 'blocked'
                    ? 'bg-rose-500/15 text-rose-700 dark:bg-[#FF4D5E]/20 dark:text-[#FF4D5E]'
                    : 'bg-white text-slate-900 shadow-sm dark:bg-white/12 dark:text-white'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Live Chat Scroll Region (`role="log"`, newest at bottom) */}
      <div
        role="log"
        aria-live="polite"
        aria-label="Incoming chat messages"
        className="flex-1 space-y-1.5 overflow-y-auto px-3 py-2.5"
      >
        {visibleMessages.length === 0 ? (
          <div className="flex h-full min-h-[160px] flex-col items-center justify-center text-center text-xs text-slate-500 dark:text-slate-400">
            <Sparkles className="h-5 w-5 text-teal-600/60 dark:text-[#19E3C4]/60" aria-hidden="true" />
            <p className="mt-2">
              {filter === 'blocked'
                ? 'No blocked messages yet.'
                : 'Start Demo chat or paste a viewer question below.'}
            </p>
          </div>
        ) : (
          visibleMessages.map((msg) => {
            const isSelected = msg.id === selectedMessageId;
            const meta = statusMeta(msg.status);
            const isBlocked = msg.status === 'blocked';

            return (
              <div
                key={msg.id}
                data-testid={`chat-row-${msg.id}`}
                className={`group relative rounded-xl border p-2.5 transition-colors ${
                  isBlocked
                    ? 'border-rose-300 bg-rose-50/90 dark:border-[#FF4D5E]/35 dark:bg-[#FF4D5E]/10'
                    : isSelected
                      ? 'border-teal-500 bg-teal-50/80 dark:border-[#19E3C4]/70 dark:bg-[#19E3C4]/10'
                      : 'border-slate-200/80 bg-slate-50/70 hover:border-slate-300 hover:bg-white dark:border-white/8 dark:bg-white/[0.03] dark:hover:border-white/15 dark:hover:bg-white/[0.06]'
                }`}
              >
                <button
                  type="button"
                  aria-label={`Select message from ${msg.user}: ${msg.text}`}
                  onClick={() => onSelectMessage(msg)}
                  className="w-full text-left cursor-pointer"
                >
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <PlatformBadgeIcon platform={msg.platform} />
                      <span className={`truncate text-xs ${roleStyle(msg.role)}`}>{msg.user}</span>
                      {msg.duplicateCount > 1 && (
                        <span
                          data-testid="duplicate-count-badge"
                          className="font-mono-tabular shrink-0 rounded bg-teal-600/15 px-1.5 py-0.5 text-[10px] font-bold text-teal-800 dark:bg-[#19E3C4]/20 dark:text-[#19E3C4]"
                        >
                          ×{msg.duplicateCount}
                        </span>
                      )}
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5 font-mono-tabular text-[10px]">
                      <span className={`font-semibold ${meta.cls}`}>{meta.label}</span>
                      <span className="text-slate-400 dark:text-slate-500">{msg.timestamp}</span>
                    </div>
                  </div>

                  {/* Text-only untrusted chat rendering (never innerHTML) */}
                  <p className="mt-1 break-words text-xs leading-snug text-slate-800 dark:text-slate-100">
                    {msg.text}
                  </p>

                  {isBlocked && msg.guardReason && (
                    <p className="mt-1 flex items-center gap-1 text-[10px] text-rose-600 dark:text-[#FF4D5E]">
                      <ShieldAlert className="h-3 w-3 shrink-0" aria-hidden="true" />
                      <span className="truncate">{msg.guardReason}</span>
                    </p>
                  )}
                </button>

                {/* Hover / Focus Action Bar */}
                {!isBlocked && (
                  <div className="mt-2 flex items-center gap-1.5 opacity-95 transition-opacity sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100">
                    <button
                      type="button"
                      aria-label={`Answer ${msg.user}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        onQuickAnswer(msg);
                      }}
                      className="inline-flex min-h-[26px] items-center gap-1 rounded-lg bg-teal-600 px-2 text-[11px] font-bold text-white hover:bg-teal-700 dark:bg-[#19E3C4] dark:text-slate-950 dark:hover:opacity-90 cursor-pointer"
                    >
                      <Check className="h-3 w-3" aria-hidden="true" />
                      <span>Answer</span>
                    </button>
                    <button
                      type="button"
                      aria-label={`Pin ${msg.user} message to stream`}
                      onClick={(e) => {
                        e.stopPropagation();
                        onPinChatToStream(msg);
                      }}
                      className="inline-flex min-h-[26px] items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-white/15 dark:bg-black/40 dark:text-slate-200 dark:hover:bg-white/10 cursor-pointer"
                    >
                      <Pin className="h-3 w-3" aria-hidden="true" />
                      <span>Pin</span>
                    </button>
                    <button
                      type="button"
                      aria-label={`Ignore ${msg.user} message`}
                      onClick={(e) => {
                        e.stopPropagation();
                        onIgnoreMessage(msg.id);
                      }}
                      className="ml-auto inline-flex min-h-[26px] items-center gap-1 rounded-lg px-2 text-[11px] text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-white/10 dark:hover:text-slate-200 cursor-pointer"
                    >
                      <Ban className="h-3 w-3" aria-hidden="true" />
                      <span>Ignore</span>
                    </button>
                  </div>
                )}
              </div>
            );
          })
        )}
        <div ref={logEndRef} />
      </div>

      {/* Source Controls + Always-Visible Quick Viewer Question Input */}
      <div className="space-y-2 border-t border-slate-200/90 bg-slate-50/90 p-3 dark:border-white/10 dark:bg-[#0B0D12]/80">
        {sourceMode === 'demo' && (
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              data-testid="demo-chat-toggle-btn"
              onClick={onToggleDemo}
              className={`inline-flex min-h-[34px] flex-1 items-center justify-center gap-1.5 rounded-xl px-3 text-xs font-bold transition-colors cursor-pointer ${
                isDemoRunning
                  ? 'bg-rose-600 text-white dark:bg-[#FF5A6A]'
                  : 'bg-teal-600 text-white hover:bg-teal-700 dark:bg-[#19E3C4] dark:text-[#0B0D12] dark:hover:opacity-90'
              }`}
            >
              {isDemoRunning ? (
                <>
                  <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                  <span>Stop Demo</span>
                </>
              ) : (
                <>
                  <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                  <span>Run Demo Chat</span>
                </>
              )}
            </button>
            <button
              type="button"
              data-testid="demo-chat-next-btn"
              disabled={isEvaluating}
              onClick={onSendNextDemo}
              className="inline-flex min-h-[34px] shrink-0 items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-800 hover:bg-slate-100 disabled:opacity-50 dark:border-white/12 dark:bg-[#1A1E27] dark:text-white dark:hover:bg-white/10 cursor-pointer"
            >
              <span>+1 Msg</span>
            </button>
          </div>
        )}

        {sourceMode === 'youtube' && (
          <div className="space-y-1.5">
            {ytConfigured === false ? (
              <div
                data-testid="youtube-key-missing"
                className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-[#FFB020]/30 dark:bg-[#FFB020]/10 dark:text-[#FFB020]"
              >
                Add <span className="font-mono-tabular font-bold">YOUTUBE_API_KEY</span> in secrets to connect YouTube Live Chat.
              </div>
            ) : (
              <>
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    aria-label="YouTube Live Video ID or URL"
                    value={ytVideoId}
                    onChange={(e) => setYtVideoId(e.target.value)}
                    placeholder="YouTube Live video ID or URL"
                    className="min-h-[34px] min-w-0 flex-1 rounded-xl border border-slate-200 bg-white px-2.5 text-xs text-slate-900 placeholder:text-slate-400 dark:border-white/10 dark:bg-[#12151C] dark:text-white"
                  />
                  <button
                    type="button"
                    onClick={handleToggleYouTubePoll}
                    className={`min-h-[34px] shrink-0 rounded-xl px-3 text-xs font-bold cursor-pointer ${
                      ytPolling
                        ? 'bg-rose-600 text-white dark:bg-[#FF5A6A]'
                        : 'bg-teal-600 text-white hover:bg-teal-700 dark:bg-[#19E3C4] dark:text-[#0B0D12] dark:hover:opacity-90'
                    }`}
                  >
                    {ytPolling ? 'Stop' : 'Connect'}
                  </button>
                </div>
                {ytStatus && <p className="text-[11px] text-slate-500 dark:text-[#9AA3B2]">{ytStatus}</p>}
              </>
            )}
          </div>
        )}

        {/* Always-Visible Quick Viewer Question Bar (instant testing in Demo & Paste) */}
        {sourceMode !== 'youtube' && (
          <form onSubmit={(e) => void handlePasteSubmit(e)} className="space-y-1.5">
            {sourceMode === 'paste' && (
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  aria-label="Viewer username"
                  value={pasteUser}
                  onChange={(e) => setPasteUser(e.target.value)}
                  maxLength={APP_CONFIG.security.maxViewerNameLength}
                  placeholder="@viewer"
                  className="min-h-[30px] w-24 rounded-lg border border-slate-200 bg-white px-2 text-xs text-slate-900 placeholder:text-slate-400 dark:border-white/10 dark:bg-[#12151C] dark:text-white"
                />
                <select
                  aria-label="Viewer message language"
                  value={pasteLang}
                  onChange={(e) => setPasteLang(e.target.value as SupportedLang)}
                  className="min-h-[30px] rounded-lg border border-slate-200 bg-white px-2 text-xs text-slate-800 dark:border-white/10 dark:bg-[#12151C] dark:text-slate-200"
                >
                  {APP_CONFIG.languages.map((l) => (
                    <option key={l.code} value={l.code}>
                      {l.code.toUpperCase()}
                    </option>
                  ))}
                </select>
                <span className="ml-auto font-mono-tabular text-[10px] text-slate-500">
                  {pasteText.length}/{APP_CONFIG.security.maxMessageLength}
                </span>
              </div>
            )}
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                data-testid="paste-chat-input"
                aria-label="Type a viewer question"
                value={pasteText}
                onChange={(e) => setPasteText(e.target.value)}
                maxLength={APP_CONFIG.security.maxMessageLength}
                placeholder={isEvaluating ? 'Gemini evaluating…' : 'Ask a viewer question…'}
                className="min-h-[36px] min-w-0 flex-1 rounded-xl border border-slate-200 bg-white px-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-teal-500 focus:outline-none dark:border-white/12 dark:bg-[#12151C] dark:text-white dark:focus:border-[#19E3C4]"
              />
              <button
                type="submit"
                data-testid="paste-chat-send-btn"
                disabled={!pasteText.trim() || isEvaluating}
                aria-label="Send viewer message"
                className="inline-flex h-[36px] w-[36px] shrink-0 items-center justify-center rounded-xl bg-teal-600 text-white hover:bg-teal-700 disabled:opacity-40 dark:bg-[#19E3C4] dark:text-[#0B0D12] dark:hover:opacity-90 cursor-pointer"
              >
                <Send className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </form>
        )}
      </div>
    </section>
  );
}
