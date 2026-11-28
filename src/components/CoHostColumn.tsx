/**
 * Co-Host Control Column (360px Right Rail on Desktop, Stacked on Mobile)
 *
 * Feature Overview:
 * Organizes the host's live AI co-pilot controls into a calm, uncluttered,
 * Stitch broadcast-control-room flow covering the 4 core workflows:
 * 1. **Auto Co-Host Mode** (`Off` | `Assist` | `Auto`) with a visual circular
 *    SVG 3-second cancel countdown ring.
 * 2. **Answer Composer** with `Gemini · XX%` confidence chip, Indigo
 *    `seller info` vs Amber `verified · source` attribution, editable draft,
 *    target SVG part selector, and electric-teal `Show on stream ⏎` button.
 * 3. **Part Chips** for instant one-tap F13 part spotlight + Gradium voice.
 * 4. **Interactive Studio Tools (`Voice` | `Scrape → SVG` | `Camera AI`)**:
 *    - **Voice**: Language picker (`EN`/`DE`/`FR`/`ES`/`TR`/`AR`), custom voice
 *      description input box to speak/explain any part live via Gradium TTS,
 *      live animated audio waveform + `"voice by Gradium"` tag, and 30-second
 *      Accessibility Audio Tour for blind & low-vision viewers.
 *    - **Scrape → SVG**: 1-click Tavily Web Scrape → Gemini Prompt Curator →
 *      F13 SVG vector overlay generator directly from the Live console.
 *    - **Camera AI**: 1 FPS Gemini Vision product & part tracker with privacy note.
 *
 * Use Cases:
 * - Reviewing or auto-sending grounded answers with zero hallucinated prices.
 * - Typing custom product/part voice descriptions in 6 languages for Gradium TTS.
 * - Scraping live web specs via Tavily and generating a fresh labelled F13 SVG
 *   without leaving the Live broadcast screen.
 */

import {
  Camera,
  CheckCircle2,
  Crosshair,
  Edit3,
  ExternalLink,
  Globe,
  Headphones,
  Loader2,
  Mic,
  Pause,
  Play,
  Send,
  SkipForward,
  Sparkles,
  Volume2,
  Wand2,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { APP_CONFIG } from '../config/appConfig';
import type {
  AutoCohostLevel,
  CameraWatchResult,
  ChatDraftAnswer,
  LiveChatMessage,
  Product,
  SceneLabel,
  SupportedLang,
} from '../types/cohost';
import { logFunctionCall } from '../utils/logger';

export type StudioToolTab = 'voice' | 'scrape' | 'camera';

interface CoHostColumnProps {
  activeProduct: Product;
  products: Product[];
  partLabels: SceneLabel[];
  activeHighlight: string | null;
  activeLang: SupportedLang;
  autoLevel: AutoCohostLevel;
  selectedMessage: LiveChatMessage | null;
  draft: ChatDraftAnswer | null;
  autoSendSecondsLeft: number | null;
  isScrapingTavily: boolean;
  isGeneratingSvgFromScrape: boolean;
  scrapeStageLabel: string | null;
  isSpeaking: boolean;
  isTourRunning: boolean;
  cameraAiOn: boolean;
  cameraReconnecting: boolean;
  latestThumbUrl: string | null;
  cameraReading: CameraWatchResult | null;
  suggestedSwitchProduct: Product | null;
  autoPinSecondsLeft: number | null;
  onChangeLang: (lang: SupportedLang) => void;
  onChangeAutoLevel: (level: AutoCohostLevel) => void;
  onCancelAutoSend: () => void;
  onUpdateDraft: (next: ChatDraftAnswer) => void;
  onShowComposerOnStream: () => void;
  onSpeakComposer: () => void;
  onSpeakCustomVoice: (text: string, lang: SupportedLang) => void;
  onSkipComposer: () => void;
  onHighlightPartChip: (label: SceneLabel) => void;
  onScrapeTavily: () => void;
  onScrapeAndGenerateSvg: (query: string) => void;
  onToggleAudioTour: () => void;
  onToggleCameraAi: () => void;
  onAcceptSwitchProduct: (productId: string) => void;
  onDismissSwitchProduct: () => void;
}

/**
 * Render the 360px right Co-Host Broadcast Studio Column.
 *
 * @param props - Composer draft, part labels, Auto Co-Host level, Voice/Scrape/Camera tools.
 * @returns Styled Stitch Co-Host control rail.
 */
export function CoHostColumn({
  activeProduct,
  products,
  partLabels,
  activeHighlight,
  activeLang,
  autoLevel,
  selectedMessage,
  draft,
  autoSendSecondsLeft,
  isScrapingTavily,
  isGeneratingSvgFromScrape,
  scrapeStageLabel,
  isSpeaking,
  isTourRunning,
  cameraAiOn,
  cameraReconnecting,
  latestThumbUrl,
  cameraReading,
  suggestedSwitchProduct,
  autoPinSecondsLeft,
  onChangeLang,
  onChangeAutoLevel,
  onCancelAutoSend,
  onUpdateDraft,
  onShowComposerOnStream,
  onSpeakComposer,
  onSpeakCustomVoice,
  onSkipComposer,
  onHighlightPartChip,
  onScrapeTavily,
  onScrapeAndGenerateSvg,
  onToggleAudioTour,
  onToggleCameraAi,
  onAcceptSwitchProduct,
  onDismissSwitchProduct,
}: CoHostColumnProps) {
  const [isEditing, setIsEditing] = useState(false);
  const [toolTab, setToolTab] = useState<StudioToolTab>('voice');
  const [voiceInput, setVoiceInput] = useState('');
  const [scrapeQuery, setScrapeQuery] = useState(activeProduct.name);

  useEffect(() => {
    setIsEditing(false);
  }, [selectedMessage?.id]);

  useEffect(() => {
    setScrapeQuery(activeProduct.name);
  }, [activeProduct.id, activeProduct.name]);

  const detectedProduct = cameraReading?.productId
    ? products.find((p) => p.id === cameraReading.productId) ?? null
    : null;

  const countdownTotal = APP_CONFIG.stage.autoSendCountdownSec || 3;
  const ringRadius = 11;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringProgress =
    autoSendSecondsLeft !== null
      ? Math.max(0, Math.min(1, autoSendSecondsLeft / countdownTotal))
      : 0;

  const handleVoiceSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const text = voiceInput.trim();
    if (!text) return;
    logFunctionCall('CoHostColumn.speakCustomVoice', { lang: activeLang, len: text.length });
    onSpeakCustomVoice(text, activeLang);
  };

  const handleScrapeDrawSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const q = scrapeQuery.trim() || activeProduct.name;
    logFunctionCall('CoHostColumn.scrapeAndGenerateSvg', { query: q });
    onScrapeAndGenerateSvg(q);
  };

  return (
    <aside
      aria-label="Co-Host answer composer and studio tools"
      data-testid="cohost-column"
      className="flex h-full min-h-0 flex-col gap-2.5 overflow-y-auto pr-0.5"
    >
      {/* 1. Auto Mode Bar with Circular 3-Second Cancel Countdown Ring */}
      <section className="cohost-glass p-3">
        <div className="flex items-center justify-between gap-2">
          <span className="font-display text-xs font-bold text-slate-900 dark:text-[#F4F6FA]">
            Auto Co-Host
          </span>
          <div
            role="group"
            aria-label="Auto co-host level"
            className="flex items-center rounded-xl border border-slate-200 bg-slate-100/90 p-0.5 text-[11px] dark:border-white/10 dark:bg-[#0B0D12]"
          >
            {(['off', 'assist', 'auto'] as const).map((lvl) => (
              <button
                key={lvl}
                type="button"
                data-testid={`auto-level-${lvl}`}
                aria-pressed={autoLevel === lvl}
                onClick={() => {
                  logFunctionCall('CoHostColumn.setAutoLevel', { level: lvl });
                  onChangeAutoLevel(lvl);
                }}
                className={`min-h-[26px] rounded-lg px-2.5 font-semibold capitalize transition-colors cursor-pointer ${
                  autoLevel === lvl
                    ? 'bg-teal-600 text-white shadow-xs dark:bg-[#19E3C4] dark:text-[#0B0D12]'
                    : 'text-slate-600 hover:text-slate-900 dark:text-[#9AA3B2] dark:hover:text-white'
                }`}
              >
                {lvl}
              </button>
            ))}
          </div>
        </div>

        <p className="mt-1 text-[11px] text-slate-500 dark:text-[#9AA3B2]">
          {autoLevel === 'off' && 'Manual: nothing airs until you click Show.'}
          {autoLevel === 'assist' && 'Assist: Gemini drafts; press Show or Enter to air.'}
          {autoLevel === 'auto' && 'Auto: safe answers ≥ 80% air after a 3s cancel ring.'}
        </p>

        {autoSendSecondsLeft !== null && (
          <div
            data-testid="auto-send-countdown"
            className="mt-2 flex items-center justify-between gap-2 rounded-xl border border-teal-400/50 bg-teal-50 px-3 py-1.5 text-xs dark:border-[#19E3C4]/40 dark:bg-[#19E3C4]/12"
          >
            <div className="flex items-center gap-2">
              <svg
                viewBox="0 0 28 28"
                className="h-7 w-7 -rotate-90 shrink-0"
                aria-hidden="true"
              >
                <circle
                  cx="14"
                  cy="14"
                  r={ringRadius}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="3"
                  className="text-slate-300 dark:text-white/15"
                />
                <circle
                  cx="14"
                  cy="14"
                  r={ringRadius}
                  fill="none"
                  stroke="#19E3C4"
                  strokeWidth="3"
                  strokeLinecap="round"
                  strokeDasharray={ringCircumference}
                  strokeDashoffset={ringCircumference * (1 - ringProgress)}
                  style={{ transition: 'stroke-dashoffset 0.9s linear' }}
                />
              </svg>
              <span className="font-semibold text-teal-800 dark:text-[#19E3C4]">
                Airing in <span className="font-mono-tabular">{autoSendSecondsLeft}s</span>…
              </span>
            </div>
            <button
              type="button"
              onClick={onCancelAutoSend}
              className="rounded-lg bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-slate-800 dark:bg-[#0B0D12] dark:text-[#F4F6FA] dark:hover:bg-white/15 cursor-pointer"
            >
              Cancel
            </button>
          </div>
        )}
      </section>

      {/* 2. Answer Composer */}
      <section aria-label="Answer composer" className="cohost-glass p-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display text-xs font-bold text-slate-900 dark:text-[#F4F6FA]">
            Answer Composer
          </h2>
          {draft && (
            <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2 py-0.5 font-mono-tabular text-[10px] font-semibold text-[#5B6CFF] dark:bg-[#5B6CFF]/15 dark:text-[#96A2FF]">
              Gemini · {Math.round(draft.confidence * 100)}%
            </span>
          )}
        </div>

        {!selectedMessage || !draft ? (
          <div className="mt-2 rounded-xl border border-dashed border-slate-300 bg-slate-50/80 px-3 py-3 text-center text-xs text-slate-500 dark:border-white/10 dark:bg-[#0B0D12]/50 dark:text-[#9AA3B2]">
            <Sparkles className="mx-auto h-4 w-4 text-teal-600/70 dark:text-[#19E3C4]/70" aria-hidden="true" />
            <p className="mt-1">
              Click any viewer message or ask a question in Chat to draft an answer.
            </p>
          </div>
        ) : (
          <div className="mt-2 space-y-2" data-testid="composer-active">
            <div className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 dark:border-white/8 dark:bg-[#0B0D12]/70">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-semibold text-teal-700 dark:text-[#19E3C4]">
                  @{selectedMessage.user}
                </span>
                {draft.sourceKind === 'verified' && draft.sourceDomain ? (
                  draft.sourceUrl ? (
                    <a
                      href={draft.sourceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-semibold text-amber-700 hover:underline dark:text-[#FFB020]"
                    >
                      <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                      <span>verified · {draft.sourceDomain}</span>
                      <ExternalLink className="h-2.5 w-2.5" aria-hidden="true" />
                    </a>
                  ) : (
                    <span className="font-semibold text-amber-700 dark:text-[#FFB020]">
                      verified · {draft.sourceDomain}
                    </span>
                  )
                ) : (
                  <span className="font-semibold text-[#5B6CFF] dark:text-[#96A2FF]">
                    {draft.needsSeller ? 'needs seller' : 'seller info'}
                  </span>
                )}
              </div>
              <p className="mt-0.5 line-clamp-2 text-xs text-slate-800 dark:text-[#F4F6FA]">
                {selectedMessage.text}
              </p>
            </div>

            {isEditing ? (
              <textarea
                aria-label="Edit draft answer"
                value={draft.answer}
                onChange={(e) => onUpdateDraft({ ...draft, answer: e.target.value.slice(0, 140) })}
                rows={2}
                maxLength={140}
                className="w-full rounded-xl border border-teal-500 bg-white px-2.5 py-1.5 text-xs text-slate-900 dark:border-[#19E3C4]/60 dark:bg-[#0B0D12] dark:text-white"
              />
            ) : (
              <p
                data-testid="composer-draft-text"
                className="rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs leading-snug text-slate-900 dark:border-white/10 dark:bg-[#1A1E27] dark:text-[#F4F6FA]"
              >
                {draft.answer || 'No draft text yet — click Edit to write an answer.'}
              </p>
            )}

            <div className="flex items-center gap-2">
              <label htmlFor="composer-part-select" className="text-[11px] text-slate-500 dark:text-[#9AA3B2]">
                Spotlight
              </label>
              <select
                id="composer-part-select"
                value={draft.labelText ?? ''}
                onChange={(e) =>
                  onUpdateDraft({
                    ...draft,
                    labelText: e.target.value || null,
                  })
                }
                className="min-h-[30px] min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-2 text-xs text-slate-900 dark:border-white/10 dark:bg-[#0B0D12] dark:text-[#F4F6FA]"
              >
                <option value="">None (card only)</option>
                {partLabels.map((lbl) => (
                  <option key={lbl.id} value={lbl.text}>
                    {lbl.text}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                data-testid="composer-show-btn"
                onClick={onShowComposerOnStream}
                className="inline-flex min-h-[36px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-teal-600 px-3 text-xs font-extrabold text-white whitespace-nowrap hover:bg-teal-700 dark:bg-[#19E3C4] dark:text-[#0B0D12] dark:hover:opacity-90 cursor-pointer"
              >
                <Send className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Show on stream</span>
                <span className="font-mono-tabular text-[10px] opacity-80">⏎</span>
              </button>

              <button
                type="button"
                aria-label="Edit draft answer"
                onClick={() => setIsEditing((v) => !v)}
                className={`inline-flex min-h-[36px] items-center gap-1 rounded-xl border px-2 text-xs font-medium cursor-pointer ${
                  isEditing
                    ? 'border-teal-600 bg-teal-50 text-teal-800 dark:border-[#19E3C4] dark:bg-[#19E3C4]/15 dark:text-[#19E3C4]'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-white/10 dark:bg-[#1A1E27] dark:text-[#F4F6FA] dark:hover:bg-white/10'
                }`}
              >
                <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
              </button>

              <button
                type="button"
                aria-label="Speak answer with Gradium voice"
                disabled={isSpeaking || !draft.answer.trim()}
                onClick={onSpeakComposer}
                className="inline-flex min-h-[36px] items-center gap-1 rounded-xl border border-slate-200 bg-white px-2 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40 dark:border-white/10 dark:bg-[#1A1E27] dark:text-[#F4F6FA] dark:hover:bg-white/10 cursor-pointer"
              >
                <Volume2 className="h-3.5 w-3.5 text-teal-600 dark:text-[#19E3C4]" aria-hidden="true" />
              </button>

              <button
                type="button"
                aria-label="Skip selected question"
                onClick={onSkipComposer}
                className="inline-flex min-h-[36px] items-center gap-1 rounded-xl border border-slate-200 bg-white px-2 text-xs font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:border-white/10 dark:bg-[#1A1E27] dark:text-[#9AA3B2] dark:hover:text-white cursor-pointer"
              >
                <SkipForward className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
        )}
      </section>

      {/* 3. Part Chips (Instant Spotlight + Voice Explanation) */}
      <section aria-label="Product part chips" className="cohost-glass p-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="truncate font-display text-xs font-bold text-slate-900 dark:text-[#F4F6FA]">
            Parts · {activeProduct.name}
          </h3>
          <span className="shrink-0 font-mono-tabular text-[10px] text-slate-500 dark:text-[#9AA3B2]">
            {partLabels.length} labels
          </span>
        </div>

        {partLabels.length === 0 ? (
          <p className="mt-1.5 text-xs text-slate-500 dark:text-[#9AA3B2]">
            Use Scrape → SVG below to generate a labelled diagram.
          </p>
        ) : (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {partLabels.map((lbl) => {
              const isActive = activeHighlight?.toLowerCase() === lbl.text.toLowerCase();
              return (
                <button
                  key={lbl.id}
                  type="button"
                  data-testid={`highlight-part-${lbl.id}`}
                  aria-pressed={isActive}
                  onClick={() => onHighlightPartChip(lbl)}
                  className={`inline-flex min-h-[30px] items-center gap-1 rounded-xl px-2.5 text-[11px] font-semibold transition-colors cursor-pointer ${
                    isActive
                      ? 'bg-teal-600 text-white shadow-xs dark:bg-[#19E3C4] dark:text-[#0B0D12]'
                      : 'border border-slate-200 bg-slate-50 text-slate-700 hover:border-teal-400 hover:bg-teal-50/70 dark:border-white/10 dark:bg-[#1A1E27] dark:text-[#F4F6FA] dark:hover:border-[#19E3C4]/50'
                  }`}
                >
                  <Crosshair className="h-3 w-3 shrink-0" aria-hidden="true" />
                  <span>{lbl.text}</span>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* 4. Interactive Studio Tools Tabs: Voice Description | Scrape → SVG | Camera AI */}
      <section aria-label="Live studio tools" className="cohost-glass flex-1 p-3">
        <div
          role="tablist"
          aria-label="Live studio workflow tabs"
          className="grid grid-cols-3 gap-1 rounded-xl border border-slate-200/90 bg-slate-100/90 p-0.5 text-[11px] dark:border-white/10 dark:bg-[#0B0D12]"
        >
          <button
            type="button"
            role="tab"
            data-testid="studio-tab-voice"
            aria-selected={toolTab === 'voice'}
            onClick={() => setToolTab('voice')}
            className={`inline-flex min-h-[30px] items-center justify-center gap-1 rounded-lg px-2 font-semibold transition-colors cursor-pointer ${
              toolTab === 'voice'
                ? 'bg-teal-600 text-white shadow-xs dark:bg-[#19E3C4] dark:text-[#0B0D12]'
                : 'text-slate-600 hover:text-slate-900 dark:text-[#9AA3B2] dark:hover:text-white'
            }`}
          >
            <Mic className="h-3 w-3 shrink-0" aria-hidden="true" />
            <span>Voice</span>
          </button>

          <button
            type="button"
            role="tab"
            data-testid="studio-tab-scrape"
            aria-selected={toolTab === 'scrape'}
            onClick={() => setToolTab('scrape')}
            className={`inline-flex min-h-[30px] items-center justify-center gap-1 rounded-lg px-2 font-semibold transition-colors cursor-pointer ${
              toolTab === 'scrape'
                ? 'bg-teal-600 text-white shadow-xs dark:bg-[#19E3C4] dark:text-[#0B0D12]'
                : 'text-slate-600 hover:text-slate-900 dark:text-[#9AA3B2] dark:hover:text-white'
            }`}
          >
            <Wand2 className="h-3 w-3 shrink-0" aria-hidden="true" />
            <span>Scrape→SVG</span>
          </button>

          <button
            type="button"
            role="tab"
            data-testid="studio-tab-camera"
            aria-selected={toolTab === 'camera'}
            onClick={() => setToolTab('camera')}
            className={`inline-flex min-h-[30px] items-center justify-center gap-1 rounded-lg px-2 font-semibold transition-colors cursor-pointer ${
              toolTab === 'camera'
                ? 'bg-teal-600 text-white shadow-xs dark:bg-[#19E3C4] dark:text-[#0B0D12]'
                : 'text-slate-600 hover:text-slate-900 dark:text-[#9AA3B2] dark:hover:text-white'
            }`}
          >
            <Camera className="h-3 w-3 shrink-0" aria-hidden="true" />
            <span>Camera AI</span>
          </button>
        </div>

        {/* TAB A: Input Voice Description Explanation (Gradium TTS + 6 Languages + 30s Accessibility Tour) */}
        {toolTab === 'voice' && (
          <div data-testid="studio-panel-voice" className="mt-2.5 space-y-2.5">
            {/* Language Picker Row */}
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold text-slate-600 dark:text-[#9AA3B2]">
                Voice language
              </span>
              <div className="flex flex-wrap items-center gap-1">
                {APP_CONFIG.languages.map((lang) => {
                  const active = activeLang === lang.code;
                  return (
                    <button
                      key={lang.code}
                      type="button"
                      data-testid={`voice-lang-${lang.code}`}
                      aria-pressed={active}
                      onClick={() => onChangeLang(lang.code)}
                      className={`rounded-md px-1.5 py-0.5 font-mono-tabular text-[10px] font-bold uppercase transition-colors cursor-pointer ${
                        active
                          ? 'bg-teal-600 text-white dark:bg-[#19E3C4] dark:text-[#0B0D12]'
                          : 'border border-slate-200 bg-white text-slate-600 hover:text-slate-900 dark:border-white/10 dark:bg-[#1A1E27] dark:text-[#9AA3B2] dark:hover:text-white'
                      }`}
                    >
                      {lang.code}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Custom Voice Description Explanation Input */}
            <form onSubmit={handleVoiceSubmit} className="space-y-2">
              <textarea
                rows={2}
                data-testid="voice-description-input"
                aria-label="Voice description explanation text"
                value={voiceInput}
                onChange={(e) => setVoiceInput(e.target.value)}
                maxLength={240}
                placeholder={`Type any ${activeProduct.name} explanation to speak live…`}
                className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-teal-500 focus:outline-none dark:border-white/12 dark:bg-[#0B0D12] dark:text-[#F4F6FA] dark:focus:border-[#19E3C4]"
              />

              <div className="flex items-center gap-1.5">
                <button
                  type="submit"
                  data-testid="voice-speak-custom-btn"
                  disabled={!voiceInput.trim() || isSpeaking}
                  className="inline-flex min-h-[34px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-teal-600 px-3 text-xs font-bold text-white hover:bg-teal-700 disabled:opacity-45 dark:bg-[#19E3C4] dark:text-[#0B0D12] dark:hover:opacity-90 cursor-pointer"
                >
                  <Volume2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{isSpeaking ? 'Speaking…' : 'Speak Live'}</span>
                </button>

                <button
                  type="button"
                  data-testid="cohost-tour-btn"
                  title="30-second Accessibility Audio Tour for blind & low-vision viewers"
                  onClick={onToggleAudioTour}
                  className={`inline-flex min-h-[34px] shrink-0 items-center gap-1 rounded-xl border px-2.5 text-xs font-semibold cursor-pointer ${
                    isTourRunning
                      ? 'border-rose-400 bg-rose-50 text-rose-700 dark:border-[#FF5A6A]/50 dark:bg-[#FF5A6A]/20 dark:text-[#FF5A6A]'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-white/12 dark:bg-[#1A1E27] dark:text-[#F4F6FA] dark:hover:bg-white/10'
                  }`}
                >
                  <Headphones className="h-3.5 w-3.5 text-teal-600 dark:text-[#19E3C4]" aria-hidden="true" />
                  <span>{isTourRunning ? 'Stop Tour' : '30s Tour'}</span>
                </button>
              </div>
            </form>

            {/* Live Waveform + Accessibility Attribution */}
            <div className="flex items-center justify-between rounded-xl border border-slate-200/80 bg-slate-50/80 px-2.5 py-2 dark:border-white/8 dark:bg-[#0B0D12]/60">
              <div className="flex items-center gap-2">
                <div className="flex h-4 items-center gap-0.5" aria-hidden="true">
                  {[0, 1, 2, 3, 4].map((i) => (
                    <span
                      key={i}
                      style={{
                        animationDelay: `${i * 110}ms`,
                        height: isSpeaking ? '14px' : '4px',
                      }}
                      className={`w-1 rounded-full bg-teal-600 transition-all dark:bg-[#19E3C4] ${
                        isSpeaking ? 'cohost-wave-bar' : 'opacity-40'
                      }`}
                    />
                  ))}
                </div>
                <span className="text-[11px] font-medium text-slate-600 dark:text-[#9AA3B2]">
                  {isSpeaking ? 'Audio playing on stream' : 'Audio description ready'}
                </span>
              </div>
              <span className="font-mono-tabular text-[10px] font-semibold text-teal-700 dark:text-[#19E3C4]">
                voice by Gradium
              </span>
            </div>
          </div>
        )}

        {/* TAB B: 1-Click Web Scraping → Generate SVG Images (Tavily → Gemini Curator → F13 SVG) */}
        {toolTab === 'scrape' && (
          <div data-testid="studio-panel-scrape" className="mt-2.5 space-y-2.5">
            <p className="text-[11px] text-slate-500 dark:text-[#9AA3B2]">
              Scrape live specs with <strong className="text-amber-600 dark:text-[#FFB020]">Tavily</strong>, curate parts with <strong className="text-[#5B6CFF] dark:text-[#96A2FF]">Gemini</strong>, and draw a fresh labelled <strong className="text-teal-700 dark:text-[#19E3C4]">F13 SVG</strong> onto the stage.
            </p>

            <form onSubmit={handleScrapeDrawSubmit} className="space-y-2">
              <input
                type="text"
                data-testid="scrape-svg-query-input"
                aria-label="Product name or URL to web scrape and draw SVG"
                value={scrapeQuery}
                onChange={(e) => setScrapeQuery(e.target.value)}
                placeholder="Product name or brand model…"
                className="min-h-[36px] w-full rounded-xl border border-slate-200 bg-white px-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-teal-500 focus:outline-none dark:border-white/12 dark:bg-[#0B0D12] dark:text-[#F4F6FA] dark:focus:border-[#19E3C4]"
              />

              <div className="flex items-center gap-1.5">
                <button
                  type="submit"
                  data-testid="scrape-and-draw-svg-btn"
                  disabled={isGeneratingSvgFromScrape || isScrapingTavily}
                  className="inline-flex min-h-[36px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-teal-600 px-3 text-xs font-bold text-white hover:bg-teal-700 disabled:opacity-50 dark:bg-[#19E3C4] dark:text-[#0B0D12] dark:hover:opacity-90 cursor-pointer"
                >
                  {isGeneratingSvgFromScrape ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      <span>{scrapeStageLabel || 'Generating SVG…'}</span>
                    </>
                  ) : (
                    <>
                      <Wand2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Scrape &amp; Draw SVG</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  data-testid="cohost-tavily-btn"
                  onClick={onScrapeTavily}
                  disabled={isScrapingTavily || isGeneratingSvgFromScrape}
                  title="Scrape web specs only via Tavily"
                  className="inline-flex min-h-[36px] shrink-0 items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-white/12 dark:bg-[#1A1E27] dark:text-[#F4F6FA] dark:hover:bg-white/10 cursor-pointer"
                >
                  {isScrapingTavily ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-amber-600 dark:text-[#FFB020]" aria-hidden="true" />
                  ) : (
                    <Globe className="h-3.5 w-3.5 text-amber-600 dark:text-[#FFB020]" aria-hidden="true" />
                  )}
                  <span>Specs</span>
                </button>
              </div>
            </form>

            {/* Scraped Verified Sources & Live Facts Summary */}
            <div className="rounded-xl border border-slate-200/80 bg-slate-50/80 p-2.5 text-[11px] dark:border-white/8 dark:bg-[#0B0D12]/60">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-slate-700 dark:text-[#F4F6FA]">
                  Verified sources ({activeProduct.webSources?.length ?? 0})
                </span>
                <span className="font-mono-tabular text-[10px] text-amber-700 dark:text-[#FFB020]">
                  Tavily + F13
                </span>
              </div>
              {activeProduct.webSources && activeProduct.webSources.length > 0 ? (
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {activeProduct.webSources.map((domain) => (
                    <span
                      key={domain}
                      className="rounded-md border border-amber-400/30 bg-amber-50 px-1.5 py-0.5 font-mono-tabular text-[10px] text-amber-800 dark:bg-[#FFB020]/10 dark:text-[#FFB020]"
                    >
                      {domain}
                    </span>
                  ))}
                </div>
              ) : (
                <p className="mt-1 text-slate-500 dark:text-[#9AA3B2]">
                  Click Scrape &amp; Draw SVG to pull live web specs and redraw {activeProduct.name}.
                </p>
              )}
            </div>
          </div>
        )}

        {/* TAB C: Camera Co-Host AI (1 FPS Gemini Vision) */}
        {toolTab === 'camera' && (
          <div data-testid="studio-panel-camera" className="mt-2.5 space-y-2.5">
            {cameraReconnecting && (
              <div className="flex items-center gap-1.5 text-[11px] text-amber-700 dark:text-[#FFB020]">
                <span className="h-2 w-2 rounded-full bg-amber-500 dark:bg-[#FFB020]" aria-hidden="true" />
                <span>Refreshing vision session…</span>
              </div>
            )}

            {suggestedSwitchProduct && (
              <div
                data-testid="camera-switch-banner"
                className="flex items-center justify-between gap-2 rounded-xl border border-teal-400 bg-teal-50 px-2.5 py-2 text-xs dark:border-[#19E3C4]/50 dark:bg-[#19E3C4]/15"
              >
                <span className="text-slate-800 dark:text-[#F4F6FA]">
                  Detected <strong>{suggestedSwitchProduct.name}</strong>.
                  {autoPinSecondsLeft !== null ? ` Pinning in ${autoPinSecondsLeft}s…` : ' Pin it?'}
                </span>
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={() => onAcceptSwitchProduct(suggestedSwitchProduct.id)}
                    className="rounded-lg bg-teal-600 px-2 py-1 text-[11px] font-bold text-white dark:bg-[#19E3C4] dark:text-[#0B0D12] cursor-pointer"
                  >
                    Pin
                  </button>
                  <button
                    type="button"
                    aria-label="Dismiss product switch suggestion"
                    onClick={onDismissSwitchProduct}
                    className="rounded-lg p-1 text-slate-500 hover:bg-slate-200 dark:text-slate-300 dark:hover:bg-white/10 cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            )}

            <div className="flex items-center gap-3">
              <div className="h-14 w-14 shrink-0 overflow-hidden rounded-xl border border-slate-200 bg-slate-100 dark:border-white/10 dark:bg-[#0B0D12]">
                {latestThumbUrl ? (
                  <img
                    src={latestThumbUrl}
                    alt="Latest camera co-host frame"
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center font-mono-tabular text-[10px] text-slate-400 dark:text-slate-500">
                    768px
                  </div>
                )}
              </div>

              <div className="min-w-0 flex-1 space-y-1 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate font-semibold text-slate-900 dark:text-[#F4F6FA]">
                    {detectedProduct ? detectedProduct.name : cameraAiOn ? 'Watching stream…' : 'Paused'}
                  </span>
                  <span className="font-mono-tabular text-[11px] font-semibold text-teal-700 dark:text-[#19E3C4]">
                    {cameraReading ? `${Math.round(cameraReading.confidence * 100)}%` : '0%'}
                  </span>
                </div>

                <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-white/10">
                  <div
                    className="h-full rounded-full bg-teal-600 transition-all duration-200 dark:bg-[#19E3C4]"
                    style={{
                      width: `${Math.round((cameraReading?.confidence ?? 0) * 100)}%`,
                    }}
                  />
                </div>

                <p className="truncate text-[11px] text-slate-500 dark:text-[#9AA3B2]">
                  Part in view:{' '}
                  <span className="font-medium text-slate-800 dark:text-[#F4F6FA]">
                    {cameraReading?.partInView || 'None'}
                  </span>
                </p>
              </div>
            </div>

            <button
              type="button"
              data-testid="camera-ai-toggle-btn"
              aria-pressed={cameraAiOn}
              onClick={onToggleCameraAi}
              className={`flex min-h-[34px] w-full items-center justify-center gap-1.5 rounded-xl border text-xs font-bold transition-colors cursor-pointer ${
                cameraAiOn
                  ? 'border-teal-500/40 bg-teal-50 text-teal-800 hover:bg-teal-100 dark:border-[#19E3C4]/40 dark:bg-[#19E3C4]/12 dark:text-[#19E3C4]'
                  : 'border-slate-200 bg-slate-100 text-slate-800 hover:bg-slate-200 dark:border-white/12 dark:bg-[#1A1E27] dark:text-[#F4F6FA] dark:hover:bg-white/10'
              }`}
            >
              {cameraAiOn ? (
                <>
                  <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Pause camera AI</span>
                </>
              ) : (
                <>
                  <Play className="h-3.5 w-3.5 text-teal-600 dark:text-[#19E3C4]" aria-hidden="true" />
                  <span>Start camera AI (1 FPS)</span>
                </>
              )}
            </button>

            <p className="text-[10px] text-slate-500 dark:text-[#9AA3B2]">
              Frames go to Gemini only while this is on; nothing is stored.
            </p>
          </div>
        )}
      </section>
    </aside>
  );
}
