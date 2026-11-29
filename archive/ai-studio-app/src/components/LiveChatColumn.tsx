/**
 * Live Chat Column for Co-Host Studio (`src/components/LiveChatColumn.tsx`)
 *
 * Feature Overview:
 * Renders the left live-shopping chat column (320 px on 1080p, 280 px on 1280px)
 * with three pluggable chat sources (`Demo`, `Paste`, `YouTube`), compact avatar
 * rows with teal `Q` question tags, duplicate question grouping (`×N`), a brief
 * teal highlight glow (`.cohost-chat-match-glow`) when a viewer question matches
 * an F13 product part, a clean empty state with quick demo actions, and a pinned
 * ask box at the bottom.
 *
 * Live Show Use Cases:
 * - Monitoring incoming buyer questions across Whatnot, YouTube, and Instagram.
 * - Clicking any viewer message to load or auto-air a grounded F13 spotlight answer.
 * - Testing multi-language Q&A, Tavily fact checks, and Aikido prompt-injection blocks.
 *
 * Inputs / Outputs:
 * - Receives `messages`, `selectedMessageId`, `matchedChatId`, demo state, and callbacks.
 * - Emits selected, answered, pinned, ignored, and manually submitted chat messages.
 *
 * Partners Used:
 * - Gemini (intent/answer drafting), Aikido (text-only rendering, zero `innerHTML`),
 *   YouTube Live Chat API (optional server-proxied polling).
 */

import {
  Ban,
  Check,
  Instagram,
  MessageSquare,
  MessageSquarePlus,
  Pin,
  Play,
  Send,
  ShieldAlert,
  Square,
  Tv,
  Youtube,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { APP_CONFIG } from '../config';
import { logFunctionCall } from '../logger';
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

interface LiveChatColumnProps {
  messages: LiveChatMessage[];
  selectedMessageId: string | null;
  matchedChatId?: string | null;
  isDemoRunning: boolean;
  isEvaluating: boolean;
  activeLang: SupportedLang;
  sourceMode: ChatSourceMode;
  onChangeSourceMode: (mode: ChatSourceMode) => void;
  onYouTubeViewersUpdate?: (count: number | null) => void;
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
 * Render a compact platform icon matching the message origin.
 *
 * @param props - Chat platform identifier.
 * @returns Lucide icon element.
 */
function PlatformIcon({ platform }: { platform: ChatPlatform }) {
  if (platform === 'youtube') {
    return <Youtube className="h-3.5 w-3.5 shrink-0 text-[#EF4444]" strokeWidth={1.75} aria-label="YouTube" />;
  }
  if (platform === 'instagram') {
    return <Instagram className="h-3.5 w-3.5 shrink-0 text-[#8A91A3]" strokeWidth={1.75} aria-label="Instagram" />;
  }
  if (platform === 'whatnot') {
    return <Tv className="h-3.5 w-3.5 shrink-0 text-[#14B8A6]" strokeWidth={1.75} aria-label="Live stream" />;
  }
  return <MessageSquarePlus className="h-3.5 w-3.5 shrink-0 text-[#8A91A3]" strokeWidth={1.75} aria-label="Manual" />;
}

/**
 * Extract a single uppercase avatar initial from a viewer handle.
 *
 * @param handle - Viewer username string.
 * @returns Single uppercase initial character.
 */
function getViewerInitial(handle: string): string {
  const cleaned = handle.replace(/^@/, '').trim();
  return (cleaned[0] || 'V').toUpperCase();
}

/**
 * Render the Co-Host Studio Live Chat Column.
 *
 * @param props - Live chat stream state, active filters, and viewer action callbacks.
 * @returns Styled Live Chat `<section>`.
 */
export function LiveChatColumn({
  messages,
  selectedMessageId,
  matchedChatId,
  isDemoRunning,
  isEvaluating,
  activeLang,
  sourceMode,
  onChangeSourceMode,
  onYouTubeViewersUpdate,
  onSelectMessage,
  onQuickAnswer,
  onPinChatToStream,
  onIgnoreMessage,
  onSubmitIncoming,
  onToggleDemo,
  onSendNextDemo,
}: LiveChatColumnProps) {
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
  const allCount = messages.filter((m) => m.status !== 'ignored').length;
  const questionCount = messages.filter(
    (m) => m.isQuestion && m.status !== 'blocked' && m.status !== 'ignored'
  ).length;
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
        .catch(() => setYtConfigured(false));
    }
  }, [sourceMode, ytConfigured]);

  useEffect(() => {
    return () => {
      if (ytTimerRef.current) window.clearTimeout(ytTimerRef.current);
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
      if (onYouTubeViewersUpdate) {
        onYouTubeViewersUpdate(
          typeof res.concurrentViewers === 'number' ? res.concurrentViewers : null
        );
      }
      setYtStatus(`Connected · ${(res.pollingIntervalMillis / 1000).toFixed(1)}s poll`);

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
    logFunctionCall('LiveChatColumn.handlePasteSubmit', { length: cleaned.length, lang: pasteLang });
    setPasteText('');
    await onSubmitIncoming({
      user: pasteUser.trim() || 'viewer',
      text: cleaned,
      language: pasteLang,
      platform: 'manual',
      role: 'viewer',
    });
  };

  return (
    <section
      aria-label="Live viewer chat"
      data-testid="live-chat-column"
      className="cohost-panel flex h-full min-h-0 flex-col overflow-hidden"
    >
      {/* Header + Source Mode + Filters */}
      <div className="shrink-0 border-b border-[#E4E7EC] px-4 py-3 dark:border-[#232836]">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display text-[15px] font-bold tracking-[-0.01em] text-[#0F1218] dark:text-[#E8EAF0]">
            Live Chat
          </h2>
          <div
            role="group"
            aria-label="Chat source mode"
            className="flex items-center rounded-[10px] border border-[#E4E7EC] bg-[#F6F7F9] p-0.5 text-[11px] dark:border-[#232836] dark:bg-[#0B0D12]"
          >
            {(['demo', 'paste', 'youtube'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                data-testid={`chat-source-${mode}`}
                aria-pressed={sourceMode === mode}
                onClick={() => onChangeSourceMode(mode)}
                className={`h-6 rounded-[8px] px-2 font-medium capitalize cursor-pointer ${
                  sourceMode === mode
                    ? 'bg-[#14B8A6] font-semibold text-[#0B0D12]'
                    : 'text-[#5B6474] hover:text-[#0F1218] dark:text-[#8A91A3] dark:hover:text-[#E8EAF0]'
                }`}
              >
                {mode}
              </button>
            ))}
          </div>
        </div>

        {/* Filter Tabs */}
        <div
          role="group"
          aria-label="Filter chat messages"
          className="mt-2.5 grid grid-cols-3 gap-1 rounded-[10px] border border-[#E4E7EC] bg-[#F6F7F9] p-0.5 text-[11px] dark:border-[#232836] dark:bg-[#0B0D12]"
        >
          {(
            [
              { id: 'all', label: `All (${allCount})` },
              { id: 'questions', label: `Q (${questionCount})` },
              { id: 'blocked', label: `Blocked (${blockedCount})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              data-testid={`chat-filter-${tab.id}`}
              aria-pressed={filter === tab.id}
              onClick={() => setFilter(tab.id)}
              className={`h-7 rounded-[8px] px-1.5 font-medium whitespace-nowrap cursor-pointer ${
                filter === tab.id
                  ? tab.id === 'blocked'
                    ? 'bg-[#EF4444]/15 font-semibold text-[#EF4444]'
                    : 'bg-white font-semibold text-[#0F1218] shadow-xs dark:bg-[#181C25] dark:text-[#E8EAF0]'
                  : 'text-[#5B6474] hover:text-[#0F1218] dark:text-[#8A91A3] dark:hover:text-[#E8EAF0]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Chat Log Scroll Area */}
      <div
        role="log"
        aria-live="polite"
        aria-label="Incoming chat messages"
        className="flex-1 min-h-0 space-y-1.5 overflow-y-auto px-3 py-2.5"
      >
        {visibleMessages.length === 0 ? (
          <div className="flex h-full min-h-[180px] flex-col items-center justify-center px-4 text-center">
            <div className="flex h-11 w-11 items-center justify-center rounded-full border border-[#E4E7EC] bg-[#F6F7F9] text-[#14B8A6] dark:border-[#232836] dark:bg-[#181C25]">
              <MessageSquare className="h-[18px] w-[18px]" strokeWidth={1.75} aria-hidden="true" />
            </div>
            <p className="mt-3 text-[13px] font-medium text-[#0F1218] dark:text-[#E8EAF0]">
              {filter === 'blocked' ? 'No blocked messages' : 'Waiting for viewer questions'}
            </p>
            <p className="mt-1 text-[12px] text-[#5B6474] dark:text-[#8A91A3]">
              {filter === 'blocked'
                ? 'Prompt-injection attacks blocked by Aikido appear here.'
                : 'Run the live demo stream or ask a question below.'}
            </p>
            {filter !== 'blocked' && sourceMode === 'demo' && (
              <div className="mt-4 flex items-center gap-2">
                <button
                  type="button"
                  data-testid="empty-run-demo-btn"
                  onClick={onToggleDemo}
                  className="inline-flex h-9 items-center gap-1.5 rounded-[10px] bg-[#14B8A6] px-3.5 text-[12px] font-semibold text-[#0B0D12] hover:bg-[#0D9488] cursor-pointer"
                >
                  <Play className="h-3.5 w-3.5 fill-current" strokeWidth={1.75} aria-hidden="true" />
                  <span>Run demo chat</span>
                </button>
                <button
                  type="button"
                  data-testid="empty-next-msg-btn"
                  disabled={isEvaluating}
                  onClick={onSendNextDemo}
                  className="inline-flex h-9 items-center rounded-[10px] border border-[#E4E7EC] bg-white px-3 text-[12px] font-medium text-[#0F1218] hover:border-[#14B8A6] disabled:opacity-45 dark:border-[#232836] dark:bg-[#181C25] dark:text-[#E8EAF0] cursor-pointer"
                >
                  +1 message
                </button>
              </div>
            )}
          </div>
        ) : (
          visibleMessages.map((msg) => {
            const isSelected = msg.id === selectedMessageId;
            const isMatched = msg.id === matchedChatId;
            const isBlocked = msg.status === 'blocked';

            return (
              <div
                key={msg.id}
                data-testid={`chat-row-${msg.id}`}
                className={`group relative rounded-[12px] border p-2.5 ${
                  isMatched ? 'cohost-chat-match-glow' : ''
                } ${
                  isBlocked
                    ? 'border-[#EF4444]/35 bg-[#EF4444]/8'
                    : isSelected
                      ? 'border-[#14B8A6] bg-[#14B8A6]/10 cohost-active-glow'
                      : 'border-[#E4E7EC] bg-[#F6F7F9]/70 hover:border-[#14B8A6]/50 dark:border-[#232836] dark:bg-[#181C25]/70 dark:hover:border-[#14B8A6]/50'
                }`}
              >
                <button
                  type="button"
                  aria-label={`Select message from ${msg.user}: ${msg.text}`}
                  onClick={() => onSelectMessage(msg)}
                  className="flex w-full items-start gap-2.5 text-left cursor-pointer"
                >
                  {/* Avatar Initial */}
                  <span
                    aria-hidden="true"
                    className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full font-display text-[11px] font-bold ${
                      isBlocked
                        ? 'bg-[#EF4444]/20 text-[#EF4444]'
                        : msg.isQuestion
                          ? 'bg-[#14B8A6]/20 text-[#14B8A6]'
                          : 'bg-[#E4E7EC] text-[#5B6474] dark:bg-[#232836] dark:text-[#8A91A3]'
                    }`}
                  >
                    {getViewerInitial(msg.user)}
                  </span>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-1.5">
                      <div className="flex min-w-0 items-center gap-1.5">
                        <PlatformIcon platform={msg.platform} />
                        <span className="truncate text-[12px] font-semibold text-[#0F1218] dark:text-[#E8EAF0]">
                          {msg.user}
                        </span>
                        {msg.isQuestion && !isBlocked && (
                          <span
                            title="Detected product question"
                            className="inline-flex h-4 items-center rounded-full bg-[#14B8A6]/18 px-1.5 font-mono-tabular text-[10px] font-semibold text-[#14B8A6]"
                          >
                            Q
                          </span>
                        )}
                        {msg.duplicateCount > 1 && (
                          <span
                            data-testid="duplicate-count-badge"
                            className="inline-flex h-4 items-center rounded-full bg-[#14B8A6]/18 px-1.5 font-mono-tabular text-[10px] font-semibold text-[#14B8A6]"
                          >
                            ×{msg.duplicateCount}
                          </span>
                        )}
                      </div>
                      <span className="shrink-0 font-mono-tabular text-[10px] text-[#5B6474] dark:text-[#8A91A3]">
                        {msg.timestamp}
                      </span>
                    </div>

                    {/* Text-only untrusted chat rendering (never innerHTML) */}
                    <p className="mt-1 break-words text-[13px] leading-[1.35] text-[#0F1218] dark:text-[#E8EAF0]">
                      {msg.text}
                    </p>

                    <div className="mt-1 flex items-center justify-between text-[10px]">
                      {isBlocked ? (
                        <span className="inline-flex items-center gap-1 font-medium text-[#EF4444]">
                          <ShieldAlert className="h-3 w-3 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                          <span className="truncate">{msg.guardReason || 'Blocked by guard'}</span>
                        </span>
                      ) : (
                        <span
                          className={`font-mono-tabular font-medium ${
                            msg.status === 'answered'
                              ? 'text-[#14B8A6]'
                              : msg.status === 'needs_seller'
                                ? 'text-[#F5B544]'
                                : 'text-[#5B6474] dark:text-[#8A91A3]'
                          }`}
                        >
                          {msg.status === 'needs_seller' ? 'needs seller' : msg.status}
                        </span>
                      )}
                    </div>
                  </div>
                </button>

                {/* Hover / Focus Action Row */}
                {!isBlocked && (
                  <div className="mt-2 flex items-center gap-1.5 opacity-95 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100">
                    <button
                      type="button"
                      aria-label={`Answer ${msg.user}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        onQuickAnswer(msg);
                      }}
                      className="inline-flex h-6 items-center gap-1 rounded-[8px] bg-[#14B8A6] px-2 text-[11px] font-semibold text-[#0B0D12] hover:bg-[#0D9488] cursor-pointer"
                    >
                      <Check className="h-3 w-3" strokeWidth={2} aria-hidden="true" />
                      <span>Answer</span>
                    </button>
                    <button
                      type="button"
                      aria-label={`Pin ${msg.user} message to stream`}
                      onClick={(e) => {
                        e.stopPropagation();
                        onPinChatToStream(msg);
                      }}
                      className="inline-flex h-6 items-center gap-1 rounded-[8px] border border-[#E4E7EC] bg-white px-2 text-[11px] font-medium text-[#0F1218] hover:border-[#14B8A6] dark:border-[#232836] dark:bg-[#12151C] dark:text-[#E8EAF0] cursor-pointer"
                    >
                      <Pin className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
                      <span>Pin</span>
                    </button>
                    <button
                      type="button"
                      aria-label={`Ignore ${msg.user} message`}
                      onClick={(e) => {
                        e.stopPropagation();
                        onIgnoreMessage(msg.id);
                      }}
                      className="ml-auto inline-flex h-6 items-center gap-1 rounded-[8px] px-1.5 text-[11px] text-[#5B6474] hover:text-[#0F1218] dark:text-[#8A91A3] dark:hover:text-[#E8EAF0] cursor-pointer"
                    >
                      <Ban className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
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

      {/* Bottom Controls + Pinned Ask Box */}
      <div className="shrink-0 space-y-2 border-t border-[#E4E7EC] bg-[#F6F7F9]/75 p-3 dark:border-[#232836] dark:bg-[#0B0D12]/60">
        {sourceMode === 'demo' && (visibleMessages.length > 0 || isDemoRunning) && (
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              data-testid="demo-chat-toggle-btn"
              onClick={onToggleDemo}
              className={`inline-flex h-8 flex-1 items-center justify-center gap-1.5 rounded-[10px] px-3 text-[12px] font-semibold cursor-pointer ${
                isDemoRunning
                  ? 'bg-[#EF4444] text-white hover:bg-[#DC2626]'
                  : 'bg-[#14B8A6] text-[#0B0D12] hover:bg-[#0D9488]'
              }`}
            >
              {isDemoRunning ? (
                <>
                  <Square className="h-3 w-3 fill-current" aria-hidden="true" />
                  <span>Stop demo</span>
                </>
              ) : (
                <>
                  <Play className="h-3 w-3 fill-current" aria-hidden="true" />
                  <span>Run demo chat</span>
                </>
              )}
            </button>
            <button
              type="button"
              data-testid="demo-chat-next-btn"
              disabled={isEvaluating}
              onClick={onSendNextDemo}
              className="inline-flex h-8 shrink-0 items-center rounded-[10px] border border-[#E4E7EC] bg-white px-2.5 text-[12px] font-medium text-[#0F1218] hover:border-[#14B8A6] disabled:opacity-45 dark:border-[#232836] dark:bg-[#181C25] dark:text-[#E8EAF0] cursor-pointer"
            >
              +1 msg
            </button>
          </div>
        )}

        {sourceMode === 'youtube' && (
          <div className="space-y-1.5">
            {ytConfigured === false ? (
              <div
                data-testid="youtube-key-missing"
                className="rounded-[10px] border border-[#F5B544]/40 bg-[#F5B544]/10 px-3 py-2 text-[12px] text-[#0F1218] dark:text-[#E8EAF0]"
              >
                Add <span className="font-mono-tabular font-semibold text-[#F5B544]">YOUTUBE_API_KEY</span> in secrets to connect YouTube Live Chat.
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
                    className="h-9 min-w-0 flex-1 rounded-[10px] border border-[#E4E7EC] bg-white px-3 text-[12px] text-[#0F1218] placeholder:text-[#5B6474] dark:border-[#232836] dark:bg-[#12151C] dark:text-[#E8EAF0] dark:placeholder:text-[#8A91A3]"
                  />
                  <button
                    type="button"
                    onClick={handleToggleYouTubePoll}
                    className={`h-9 shrink-0 rounded-[10px] px-3 text-[12px] font-semibold cursor-pointer ${
                      ytPolling
                        ? 'bg-[#EF4444] text-white'
                        : 'bg-[#14B8A6] text-[#0B0D12] hover:bg-[#0D9488]'
                    }`}
                  >
                    {ytPolling ? 'Stop' : 'Connect'}
                  </button>
                </div>
                {ytStatus && (
                  <p className="text-[11px] text-[#5B6474] dark:text-[#8A91A3]">{ytStatus}</p>
                )}
              </>
            )}
          </div>
        )}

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
                  className="h-7 w-24 rounded-[8px] border border-[#E4E7EC] bg-white px-2 text-[11px] text-[#0F1218] dark:border-[#232836] dark:bg-[#12151C] dark:text-[#E8EAF0]"
                />
                <select
                  aria-label="Viewer message language"
                  value={pasteLang}
                  onChange={(e) => setPasteLang(e.target.value as SupportedLang)}
                  className="h-7 rounded-[8px] border border-[#E4E7EC] bg-white px-2 text-[11px] text-[#0F1218] dark:border-[#232836] dark:bg-[#12151C] dark:text-[#E8EAF0]"
                >
                  {APP_CONFIG.languages.map((l) => (
                    <option key={l.code} value={l.code}>
                      {l.code.toUpperCase()}
                    </option>
                  ))}
                </select>
                <span className="ml-auto font-mono-tabular text-[10px] text-[#5B6474] dark:text-[#8A91A3]">
                  {pasteText.length}/{APP_CONFIG.security.maxMessageLength}
                </span>
              </div>
            )}

            <div className="flex items-center gap-1.5">
              <input
                type="text"
                data-testid="paste-chat-input"
                aria-label="Ask a viewer question"
                value={pasteText}
                onChange={(e) => setPasteText(e.target.value)}
                maxLength={APP_CONFIG.security.maxMessageLength}
                placeholder={isEvaluating ? 'Gemini evaluating…' : 'Ask a viewer question…'}
                className="h-9 min-w-0 flex-1 rounded-[10px] border border-[#E4E7EC] bg-white px-3 text-[12px] text-[#0F1218] placeholder:text-[#5B6474] focus:border-[#14B8A6] focus:outline-none dark:border-[#232836] dark:bg-[#12151C] dark:text-[#E8EAF0] dark:placeholder:text-[#8A91A3]"
              />
              <button
                type="submit"
                data-testid="paste-chat-send-btn"
                disabled={!pasteText.trim() || isEvaluating}
                aria-label="Send viewer message"
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] border border-[#E4E7EC] bg-white text-[#14B8A6] hover:border-[#14B8A6] hover:bg-[#14B8A6]/10 disabled:opacity-40 dark:border-[#232836] dark:bg-[#181C25] cursor-pointer"
              >
                <Send className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              </button>
            </div>
          </form>
        )}
      </div>
    </section>
  );
}
