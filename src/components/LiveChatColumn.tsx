/**
 * Live Chat Column (320px Left Rail on Desktop, Stacked on Mobile)
 *
 * Feature Overview:
 * Renders the unified live-shopping viewer chat stream with three pluggable
 * source adapters:
 * - `demo` (default): Scripted realistic multi-language messages (including
 *   duplicate questions & prompt-injection attempts) with Play / Next triggers.
 * - `paste`: Fast manual viewer message composer for live testing or pasting
 *   questions from Instagram/TikTok/Whatnot.
 * - `youtube`: Polls YouTube Live Chat API (`liveChatMessages.list`) via
 *   `/api/partners/youtube-chat` using server-side `YOUTUBE_API_KEY` at the
 *   exact `pollingIntervalMillis` returned by YouTube (showing "Add YOUTUBE_API_KEY"
 *   if unset).
 *
 * Includes `All` / `Questions` / `Blocked` filters (Gemini-detected questions,
 * not `?` alone), role styling (seller gold `#FFB020`, moderator sky blue,
 * first-time buyer electric teal `#19E3C4` outline), grouped duplicate badges
 * (`×4`), click-to-load into Composer, hover actions (**Answer**, **Pin to
 * stream**, **Ignore**), and `role="log"` live region capped at 200 in-memory
 * / 50 visible rows.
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
    return <Youtube className="h-3.5 w-3.5 shrink-0 text-[#FF4D5E]" aria-label="YouTube" />;
  }
  if (platform === 'instagram') {
    return <Instagram className="h-3.5 w-3.5 shrink-0 text-pink-400" aria-label="Instagram" />;
  }
  if (platform === 'whatnot') {
    return <Tv className="h-3.5 w-3.5 shrink-0 text-[#19E3C4]" aria-label="Live stream" />;
  }
  return <MessageSquarePlus className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-label="Manual" />;
}

/**
 * Render the 320px Live Chat Column with source adapters, filters, and hover controls.
 *
 * @param props - Message list, selection, demo runner state, and action callbacks.
 * @returns Dark glass chat column.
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

  // Paste mode form state
  const [pasteUser, setPasteUser] = useState('mila_k');
  const [pasteText, setPasteText] = useState('');
  const [pasteLang, setPasteLang] = useState<SupportedLang>(activeLang);

  // YouTube mode state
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

  // Keep newest messages scrolled into view at the bottom.
  useEffect(() => {
    logEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [visibleMessages.length]);

  // Probe YouTube key presence when user opens the YouTube tab.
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
      void pollYouTubeChatClient({}).then((res) => {
        setYtConfigured(res.configured);
        if (!res.configured) {
          setYtStatus('Add YOUTUBE_API_KEY in secrets to connect YouTube Live Chat.');
        }
      }).catch(() => {
        setYtConfigured(false);
      });
    }
  }, [sourceMode, ytConfigured]);

  // Clean up YouTube timer on unmount.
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
        return { label: 'answered', cls: 'text-[#19E3C4]' };
      case 'needs_seller':
        return { label: 'needs seller', cls: 'text-[#FFB020]' };
      case 'blocked':
        return { label: 'blocked', cls: 'text-[#FF4D5E]' };
      default:
        return { label: 'queued', cls: 'text-slate-400' };
    }
  };

  const roleStyle = (role: ChatRole) => {
    switch (role) {
      case 'seller':
        return 'text-[#FFB020] font-bold';
      case 'moderator':
        return 'text-sky-400 font-semibold';
      case 'first_time':
        return 'text-slate-100 font-semibold border border-[#19E3C4]/60 rounded px-1.5 py-0.5';
      default:
        return 'text-slate-200 font-semibold';
    }
  };

  return (
    <section
      aria-label="Live viewer chat"
      data-testid="live-chat-column"
      className="cohost-glass flex h-full min-h-[420px] flex-col overflow-hidden"
    >
      {/* Header + Source Mode Switcher */}
      <div className="border-b border-white/10 px-3.5 py-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display text-sm font-bold text-white">Live Chat</h2>
          <div
            role="group"
            aria-label="Chat source mode"
            className="flex items-center rounded-xl border border-white/10 bg-black/40 p-0.5 text-[11px]"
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
                    ? 'bg-[#19E3C4] font-bold text-slate-950'
                    : 'text-slate-400 hover:text-white'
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
          className="mt-2.5 grid grid-cols-3 gap-1 rounded-xl border border-white/10 bg-black/30 p-1 text-xs"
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
              className={`min-h-[30px] rounded-lg px-2 text-[11px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
                filter === tab.id
                  ? tab.id === 'blocked'
                    ? 'bg-[#FF4D5E]/20 text-[#FF4D5E]'
                    : 'bg-white/12 text-white'
                  : 'text-slate-400 hover:text-slate-200'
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
          <div className="flex h-full min-h-[160px] flex-col items-center justify-center text-center text-xs text-slate-400">
            <Sparkles className="h-5 w-5 text-[#19E3C4]/60" aria-hidden="true" />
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
                    ? 'border-[#FF4D5E]/35 bg-[#FF4D5E]/10'
                    : isSelected
                      ? 'border-[#19E3C4]/70 bg-[#19E3C4]/10'
                      : 'border-white/8 bg-white/[0.03] hover:border-white/15 hover:bg-white/[0.06]'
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
                          className="font-mono-tabular shrink-0 rounded bg-[#19E3C4]/20 px-1.5 py-0.5 text-[10px] font-bold text-[#19E3C4]"
                        >
                          ×{msg.duplicateCount}
                        </span>
                      )}
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5 font-mono-tabular text-[10px]">
                      <span className={`font-semibold ${meta.cls}`}>{meta.label}</span>
                      <span className="text-slate-500">{msg.timestamp}</span>
                    </div>
                  </div>

                  {/* Text-only untrusted chat rendering (never innerHTML) */}
                  <p className="mt-1 break-words text-xs leading-snug text-slate-100">
                    {msg.text}
                  </p>

                  {isBlocked && msg.guardReason && (
                    <p className="mt-1 flex items-center gap-1 text-[10px] text-[#FF4D5E]">
                      <ShieldAlert className="h-3 w-3 shrink-0" aria-hidden="true" />
                      <span className="truncate">{msg.guardReason}</span>
                    </p>
                  )}
                </button>

                {/* Hover / Focus Action Bar */}
                {!isBlocked && (
                  <div className="mt-2 flex items-center gap-1.5 opacity-90 transition-opacity sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100">
                    <button
                      type="button"
                      aria-label={`Answer ${msg.user}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        onQuickAnswer(msg);
                      }}
                      className="inline-flex min-h-[26px] items-center gap-1 rounded-lg bg-[#19E3C4] px-2 text-[11px] font-bold text-slate-950 hover:opacity-90 cursor-pointer"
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
                      className="inline-flex min-h-[26px] items-center gap-1 rounded-lg border border-white/15 bg-black/40 px-2 text-[11px] font-medium text-slate-200 hover:bg-white/10 cursor-pointer"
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
                      className="ml-auto inline-flex min-h-[26px] items-center gap-1 rounded-lg px-2 text-[11px] text-slate-400 hover:bg-white/10 hover:text-slate-200 cursor-pointer"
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

      {/* Source-Specific Bottom Dock */}
      <div className="border-t border-white/10 bg-black/35 p-3">
        {sourceMode === 'demo' && (
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <button
                type="button"
                data-testid="demo-chat-toggle-btn"
                onClick={onToggleDemo}
                className={`inline-flex min-h-[38px] flex-1 items-center justify-center gap-1.5 rounded-xl px-3 text-xs font-bold transition-colors cursor-pointer ${
                  isDemoRunning
                    ? 'bg-[#FF4D5E] text-white'
                    : 'bg-[#19E3C4] text-slate-950 hover:opacity-90'
                }`}
              >
                {isDemoRunning ? (
                  <>
                    <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                    <span>Stop Demo Feed</span>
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
                className="inline-flex min-h-[38px] shrink-0 items-center gap-1 rounded-xl border border-white/15 bg-white/5 px-3 text-xs font-semibold text-white hover:bg-white/10 disabled:opacity-50 cursor-pointer"
              >
                <span>+1 Msg</span>
              </button>
            </div>
            <p className="text-[11px] text-slate-400">
              {isEvaluating ? 'Gemini evaluating message…' : 'Click any message to load it into Co-Host.'}
            </p>
          </div>
        )}

        {sourceMode === 'paste' && (
          <form onSubmit={(e) => void handlePasteSubmit(e)} className="space-y-2">
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                aria-label="Viewer username"
                value={pasteUser}
                onChange={(e) => setPasteUser(e.target.value)}
                maxLength={APP_CONFIG.security.maxViewerNameLength}
                placeholder="@viewer"
                className="min-h-[34px] w-28 rounded-lg border border-white/10 bg-black/50 px-2.5 text-xs text-white placeholder:text-slate-500"
              />
              <select
                aria-label="Viewer message language"
                value={pasteLang}
                onChange={(e) => setPasteLang(e.target.value as SupportedLang)}
                className="min-h-[34px] rounded-lg border border-white/10 bg-black/50 px-2 text-xs text-slate-200"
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
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                data-testid="paste-chat-input"
                aria-label="Paste or type viewer chat message"
                value={pasteText}
                onChange={(e) => setPasteText(e.target.value)}
                maxLength={APP_CONFIG.security.maxMessageLength}
                placeholder="Paste viewer question…"
                className="min-h-[38px] min-w-0 flex-1 rounded-xl border border-white/10 bg-black/50 px-3 text-xs text-white placeholder:text-slate-500"
              />
              <button
                type="submit"
                data-testid="paste-chat-send-btn"
                disabled={!pasteText.trim() || isEvaluating}
                aria-label="Send viewer message"
                className="inline-flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-xl bg-[#19E3C4] text-slate-950 hover:opacity-90 disabled:opacity-40 cursor-pointer"
              >
                <Send className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </form>
        )}

        {sourceMode === 'youtube' && (
          <div className="space-y-2">
            {ytConfigured === false ? (
              <div
                data-testid="youtube-key-missing"
                className="rounded-xl border border-[#FFB020]/30 bg-[#FFB020]/10 px-3 py-2 text-xs text-[#FFB020]"
              >
                Add <span className="font-mono-tabular font-bold">YOUTUBE_API_KEY</span> in AI Studio secrets to connect YouTube Live Chat.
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
                    className="min-h-[36px] min-w-0 flex-1 rounded-xl border border-white/10 bg-black/50 px-3 text-xs text-white placeholder:text-slate-500"
                  />
                  <button
                    type="button"
                    onClick={handleToggleYouTubePoll}
                    className={`min-h-[36px] shrink-0 rounded-xl px-3 text-xs font-bold cursor-pointer ${
                      ytPolling
                        ? 'bg-[#FF4D5E] text-white'
                        : 'bg-[#19E3C4] text-slate-950 hover:opacity-90'
                    }`}
                  >
                    {ytPolling ? 'Stop' : 'Connect'}
                  </button>
                </div>
                {ytStatus && <p className="text-[11px] text-slate-400">{ytStatus}</p>}
              </>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
