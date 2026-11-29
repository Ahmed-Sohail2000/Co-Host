/**
 * Co-Host Control Panel for Co-Host Studio (`src/components/CoHostColumn.tsx`)
 *
 * Feature Overview:
 * Right studio column (360 px on 1080p, 330 px on 1280px) organized into
 * 4 crisp, non-scrolling tabs so every primary action (`Show on stream`,
 * `Speak live`, `30 s tour`, `Say it, see it`) stays fully visible above the fold:
 * 1. **Answer**: Grounded Gemini Answer Composer with confidence chip, seller vs
 *    Tavily-verified source tag, part spotlight selector, `Show on stream ⏎`
 *    primary teal button, plus quick Tavily web spec check & redraw.
 * 2. **Parts**: Clean 2-column grid of product part chips bound to hotkeys `1–9`.
 * 3. **Voice**: 6 languages (`EN DE TR AR FR ES`), text box, `Speak live` primary
 *    button, `30 s tour` secondary button, Gradium audio waveform, and Hold-`V`
 *    **"Say it, see it"** push-to-talk voice-to-F13 drawing control.
 * 4. **Camera AI**: 768 px frame preview, detected product + confidence bar,
 *    auto-switch suggestion banner, and 1 FPS Gemini Vision toggle.
 *
 * Live Show Use Cases:
 * - Reviewing or auto-airing viewer answers with one tap or `Enter`.
 * - Triggering any product part spotlight (`1–9`) or speaking in 6 languages.
 * - Holding `V` to say a product spec aloud and draw a fresh F13 overlay live.
 *
 * Inputs / Outputs:
 * - Receives active product, part labels, selected chat draft, voice/tour/say-it
 *   state, Camera AI state, and action callbacks.
 *
 * Partners Used:
 * - Gemini (Answer Composer, Prompt Curator, Camera AI), Gradium (Voice + 30s tour),
 *   Tavily (Web spec verification), F13 Espresso (Say it, see it + Scrape→SVG).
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
import { APP_CONFIG } from '../config';
import { logFunctionCall } from '../logger';
import type {
  CameraWatchResult,
  ChatDraftAnswer,
  LiveChatMessage,
  Product,
  SceneLabel,
  SupportedLang,
} from '../types/cohost';

export type CoHostPanelTab = 'answer' | 'parts' | 'voice' | 'camera';

interface CoHostColumnProps {
  activeProduct: Product;
  products: Product[];
  partLabels: SceneLabel[];
  activeHighlight: string | null;
  activeLang: SupportedLang;
  selectedMessage: LiveChatMessage | null;
  draft: ChatDraftAnswer | null;
  autoSendSecondsLeft: number | null;
  isScrapingTavily: boolean;
  isGeneratingSvgFromScrape: boolean;
  scrapeStageLabel: string | null;
  isSpeaking: boolean;
  isTourRunning: boolean;
  isSayItListening: boolean;
  sayItTranscript: string;
  sayItSupported: boolean;
  cameraAiOn: boolean;
  cameraReconnecting: boolean;
  latestThumbUrl: string | null;
  cameraReading: CameraWatchResult | null;
  suggestedSwitchProduct: Product | null;
  autoPinSecondsLeft: number | null;
  onChangeLang: (lang: SupportedLang) => void;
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
  onStartSayItSeeIt: () => void;
  onStopSayItSeeIt: () => void;
  onToggleCameraAi: () => void;
  onAcceptSwitchProduct: (productId: string) => void;
  onDismissSwitchProduct: () => void;
}

/**
 * Render the 4-tab Co-Host Studio right control column.
 *
 * @param props - Composer draft, part chips, Gradium voice/tour/say-it controls, and Camera AI state.
 * @returns Right column `<aside>` panel.
 */
export function CoHostColumn({
  activeProduct,
  products,
  partLabels,
  activeHighlight,
  activeLang,
  selectedMessage,
  draft,
  autoSendSecondsLeft,
  isScrapingTavily,
  isGeneratingSvgFromScrape,
  scrapeStageLabel,
  isSpeaking,
  isTourRunning,
  isSayItListening,
  sayItTranscript,
  sayItSupported,
  cameraAiOn,
  cameraReconnecting,
  latestThumbUrl,
  cameraReading,
  suggestedSwitchProduct,
  autoPinSecondsLeft,
  onChangeLang,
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
  onStartSayItSeeIt,
  onStopSayItSeeIt,
  onToggleCameraAi,
  onAcceptSwitchProduct,
  onDismissSwitchProduct,
}: CoHostColumnProps) {
  const [activeTab, setActiveTab] = useState<CoHostPanelTab>('answer');
  const [isEditing, setIsEditing] = useState(false);
  const [voiceInput, setVoiceInput] = useState('');
  const [scrapeQuery, setScrapeQuery] = useState(activeProduct.name);

  useEffect(() => {
    setIsEditing(false);
    if (selectedMessage && draft) {
      setActiveTab('answer');
    }
  }, [selectedMessage?.id, draft]);

  useEffect(() => {
    setScrapeQuery(activeProduct.name);
  }, [activeProduct.id, activeProduct.name]);

  const detectedProduct = cameraReading?.productId
    ? products.find((p) => p.id === cameraReading.productId) ?? null
    : null;

  const countdownTotal = APP_CONFIG.stage.autoSendCountdownSec || 3;
  const ringRadius = 10;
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

  const tabs: Array<{ id: CoHostPanelTab; label: string; count?: number }> = [
    { id: 'answer', label: 'Answer' },
    { id: 'parts', label: 'Parts', count: partLabels.length },
    { id: 'voice', label: 'Voice' },
    { id: 'camera', label: 'Camera AI' },
  ];

  return (
    <aside
      aria-label="Co-Host control panel"
      data-testid="cohost-column"
      className="cohost-panel flex h-full min-h-0 flex-col overflow-hidden"
    >
      {/* Top 4-Tab Bar */}
      <div className="shrink-0 border-b border-[#E4E7EC] p-2.5 dark:border-[#232836]">
        <div
          role="tablist"
          aria-label="Co-Host panels"
          className="grid grid-cols-4 gap-1 rounded-[10px] border border-[#E4E7EC] bg-[#F6F7F9] p-0.5 text-[12px] dark:border-[#232836] dark:bg-[#0B0D12]"
        >
          {tabs.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                data-testid={`cohost-tab-${tab.id}`}
                aria-selected={active}
                onClick={() => setActiveTab(tab.id)}
                className={`flex h-8 items-center justify-center gap-1 rounded-[8px] px-1.5 font-medium whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-[#14B8A6] font-semibold text-[#0B0D12]'
                    : 'text-[#5B6474] hover:text-[#0F1218] dark:text-[#8A91A3] dark:hover:text-[#E8EAF0]'
                }`}
              >
                <span>{tab.label}</span>
                {typeof tab.count === 'number' && tab.count > 0 && (
                  <span
                    className={`font-mono-tabular text-[10px] ${
                      active ? 'text-[#0B0D12]/80' : 'text-[#5B6474] dark:text-[#8A91A3]'
                    }`}
                  >
                    {tab.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Auto-Send Countdown Strip (shown only during active Auto countdown) */}
        {autoSendSecondsLeft !== null && (
          <div
            data-testid="auto-send-countdown"
            className="mt-2 flex items-center justify-between gap-2 rounded-[10px] border border-[#14B8A6]/40 bg-[#14B8A6]/12 px-2.5 py-1.5 text-[12px]"
          >
            <div className="flex items-center gap-2">
              <svg viewBox="0 0 26 26" className="h-6 w-6 -rotate-90 shrink-0" aria-hidden="true">
                <circle
                  cx="13"
                  cy="13"
                  r={ringRadius}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.5"
                  className="text-[#8A91A3]/25"
                />
                <circle
                  cx="13"
                  cy="13"
                  r={ringRadius}
                  fill="none"
                  stroke="#14B8A6"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeDasharray={ringCircumference}
                  strokeDashoffset={ringCircumference * (1 - ringProgress)}
                  style={{ transition: 'stroke-dashoffset 0.9s linear' }}
                />
              </svg>
              <span className="font-semibold text-[#14B8A6]">
                Airing in <span className="font-mono-tabular">{autoSendSecondsLeft}s</span>…
              </span>
            </div>
            <button
              type="button"
              onClick={onCancelAutoSend}
              className="rounded-[8px] border border-[#E4E7EC] bg-white px-2 py-0.5 text-[11px] font-semibold text-[#0F1218] dark:border-[#232836] dark:bg-[#12151C] dark:text-[#E8EAF0] cursor-pointer"
            >
              Cancel
            </button>
          </div>
        )}
      </div>

      {/* Tab Body */}
      <div className="flex-1 min-h-0 overflow-y-auto p-4">
        {/* TAB 1: ANSWER COMPOSER */}
        {activeTab === 'answer' && (
          <div data-testid="cohost-panel-answer" className="flex h-full flex-col justify-between gap-4">
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display text-[14px] font-bold text-[#0F1218] dark:text-[#E8EAF0]">
                  Answer Composer
                </h2>
                {draft && (
                  <span className="rounded-full border border-[#14B8A6]/35 bg-[#14B8A6]/12 px-2 py-0.5 font-mono-tabular text-[11px] font-medium text-[#14B8A6]">
                    Gemini · {Math.round(draft.confidence * 100)}%
                  </span>
                )}
              </div>

              {!selectedMessage || !draft ? (
                <div className="rounded-[12px] border border-dashed border-[#E4E7EC] bg-[#F6F7F9]/70 px-4 py-6 text-center dark:border-[#232836] dark:bg-[#0B0D12]/50">
                  <Sparkles className="mx-auto h-5 w-5 text-[#14B8A6]" strokeWidth={1.75} aria-hidden="true" />
                  <p className="mt-2 text-[13px] font-medium text-[#0F1218] dark:text-[#E8EAF0]">
                    Select a viewer question
                  </p>
                  <p className="mt-1 text-[12px] text-[#5B6474] dark:text-[#8A91A3]">
                    Gemini drafts a short answer grounded to {activeProduct.name} facts and highlights the matching F13 part.
                  </p>
                </div>
              ) : (
                <div className="space-y-3" data-testid="composer-active">
                  <div className="rounded-[12px] border border-[#E4E7EC] bg-[#F6F7F9] px-3 py-2 dark:border-[#232836] dark:bg-[#0B0D12]/70">
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="font-semibold text-[#14B8A6]">@{selectedMessage.user}</span>
                      {draft.sourceKind === 'verified' && draft.sourceDomain ? (
                        draft.sourceUrl ? (
                          <a
                            href={draft.sourceUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 font-mono-tabular font-medium text-[#F5B544] hover:underline"
                          >
                            <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                            <span>verified · {draft.sourceDomain}</span>
                            <ExternalLink className="h-2.5 w-2.5" aria-hidden="true" />
                          </a>
                        ) : (
                          <span className="font-mono-tabular font-medium text-[#F5B544]">
                            verified · {draft.sourceDomain}
                          </span>
                        )
                      ) : (
                        <span className="font-mono-tabular text-[#5B6474] dark:text-[#8A91A3]">
                          {draft.needsSeller ? 'needs seller' : 'seller facts'}
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-[13px] leading-snug text-[#0F1218] dark:text-[#E8EAF0]">
                      {selectedMessage.text}
                    </p>
                  </div>

                  {isEditing ? (
                    <textarea
                      aria-label="Edit draft answer"
                      value={draft.answer}
                      onChange={(e) => onUpdateDraft({ ...draft, answer: e.target.value.slice(0, 140) })}
                      rows={3}
                      maxLength={140}
                      className="w-full rounded-[10px] border border-[#14B8A6] bg-white px-3 py-2 text-[13px] text-[#0F1218] focus:outline-none dark:bg-[#0B0D12] dark:text-[#E8EAF0]"
                    />
                  ) : (
                    <p
                      data-testid="composer-draft-text"
                      className="rounded-[12px] border border-[#E4E7EC] bg-white px-3 py-2.5 text-[13px] leading-relaxed text-[#0F1218] dark:border-[#232836] dark:bg-[#181C25] dark:text-[#E8EAF0]"
                    >
                      {draft.answer || 'No draft text yet — click Edit to write an answer.'}
                    </p>
                  )}

                  <div className="flex items-center gap-2">
                    <label
                      htmlFor="composer-part-select"
                      className="shrink-0 text-[12px] text-[#5B6474] dark:text-[#8A91A3]"
                    >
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
                      className="h-9 min-w-0 flex-1 rounded-[10px] border border-[#E4E7EC] bg-white px-2.5 text-[12px] text-[#0F1218] dark:border-[#232836] dark:bg-[#0B0D12] dark:text-[#E8EAF0]"
                    >
                      <option value="">None (card only)</option>
                      {partLabels.map((lbl) => (
                        <option key={lbl.id} value={lbl.text}>
                          {lbl.text}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Single Primary Teal CTA + Secondary Icon Controls */}
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      data-testid="composer-show-btn"
                      onClick={onShowComposerOnStream}
                      className="inline-flex h-10 flex-1 items-center justify-center gap-2 rounded-[10px] bg-[#14B8A6] px-3 text-[13px] font-semibold text-[#0B0D12] whitespace-nowrap hover:bg-[#0D9488] cursor-pointer"
                    >
                      <Send className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                      <span>Show on stream</span>
                      <span className="rounded bg-[#0B0D12]/15 px-1.5 py-0.5 font-mono-tabular text-[10px]">
                        ⏎
                      </span>
                    </button>

                    <button
                      type="button"
                      aria-label="Edit draft answer"
                      title="Edit answer"
                      onClick={() => setIsEditing((v) => !v)}
                      className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] border cursor-pointer ${
                        isEditing
                          ? 'border-[#14B8A6] bg-[#14B8A6]/15 text-[#14B8A6]'
                          : 'border-[#E4E7EC] bg-white text-[#5B6474] hover:border-[#14B8A6] hover:text-[#0F1218] dark:border-[#232836] dark:bg-[#181C25] dark:text-[#8A91A3] dark:hover:text-[#E8EAF0]'
                      }`}
                    >
                      <Edit3 className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                    </button>

                    <button
                      type="button"
                      aria-label="Speak answer with Gradium voice"
                      title="Speak answer"
                      disabled={isSpeaking || !draft.answer.trim()}
                      onClick={onSpeakComposer}
                      className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] border border-[#E4E7EC] bg-white text-[#14B8A6] hover:border-[#14B8A6] disabled:opacity-40 dark:border-[#232836] dark:bg-[#181C25] cursor-pointer"
                    >
                      <Volume2 className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                    </button>

                    <button
                      type="button"
                      aria-label="Skip selected question"
                      title="Skip"
                      onClick={onSkipComposer}
                      className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] border border-[#E4E7EC] bg-white text-[#5B6474] hover:border-[#14B8A6] hover:text-[#0F1218] dark:border-[#232836] dark:bg-[#181C25] dark:text-[#8A91A3] dark:hover:text-[#E8EAF0] cursor-pointer"
                    >
                      <SkipForward className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Compact Tavily Web Verify + Scrape→F13 Redraw Box */}
            <div className="space-y-2 border-t border-[#E4E7EC] pt-3 dark:border-[#232836]">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-medium text-[#5B6474] dark:text-[#8A91A3]">
                  Live web specs &amp; F13 redraw
                </span>
                <span className="font-mono-tabular text-[#5B6474] dark:text-[#8A91A3]">
                  Tavily + F13
                </span>
              </div>
              <form onSubmit={handleScrapeDrawSubmit} className="flex items-center gap-1.5">
                <input
                  type="text"
                  data-testid="scrape-svg-query-input"
                  aria-label="Product name to verify specs or redraw F13 SVG"
                  value={scrapeQuery}
                  onChange={(e) => setScrapeQuery(e.target.value)}
                  placeholder="Product name or model…"
                  className="h-9 min-w-0 flex-1 rounded-[10px] border border-[#E4E7EC] bg-[#F6F7F9] px-2.5 text-[12px] text-[#0F1218] dark:border-[#232836] dark:bg-[#0B0D12] dark:text-[#E8EAF0]"
                />
                <button
                  type="button"
                  data-testid="cohost-tavily-btn"
                  title="Verify specs on the web via Tavily"
                  disabled={isScrapingTavily || isGeneratingSvgFromScrape}
                  onClick={onScrapeTavily}
                  className="inline-flex h-9 shrink-0 items-center gap-1 rounded-[10px] border border-[#E4E7EC] bg-white px-2.5 text-[12px] font-medium text-[#0F1218] hover:border-[#14B8A6] disabled:opacity-45 dark:border-[#232836] dark:bg-[#181C25] dark:text-[#E8EAF0] cursor-pointer"
                >
                  {isScrapingTavily ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-[#14B8A6]" aria-hidden="true" />
                  ) : (
                    <Globe className="h-3.5 w-3.5 text-[#14B8A6]" strokeWidth={1.75} aria-hidden="true" />
                  )}
                  <span>Specs</span>
                </button>
                <button
                  type="submit"
                  data-testid="scrape-and-draw-svg-btn"
                  title="Scrape specs and redraw F13 SVG + Photo"
                  disabled={isGeneratingSvgFromScrape || isScrapingTavily}
                  className="inline-flex h-9 shrink-0 items-center gap-1 rounded-[10px] border border-[#14B8A6]/50 bg-[#14B8A6]/12 px-2.5 text-[12px] font-semibold text-[#14B8A6] hover:bg-[#14B8A6]/20 disabled:opacity-45 cursor-pointer"
                >
                  {isGeneratingSvgFromScrape ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Wand2 className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                  )}
                  <span>{isGeneratingSvgFromScrape ? scrapeStageLabel || 'Drawing…' : 'Redraw'}</span>
                </button>
              </form>
            </div>
          </div>
        )}

        {/* TAB 2: PARTS GRID (2-COLUMN, 1–9 HOTKEYS) */}
        {activeTab === 'parts' && (
          <div data-testid="cohost-panel-parts" className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="truncate font-display text-[14px] font-bold text-[#0F1218] dark:text-[#E8EAF0]">
                {activeProduct.name}
              </h2>
              <span className="shrink-0 font-mono-tabular text-[11px] text-[#5B6474] dark:text-[#8A91A3]">
                Keys 1–9
              </span>
            </div>

            {partLabels.length === 0 ? (
              <div className="rounded-[12px] border border-dashed border-[#E4E7EC] p-5 text-center text-[12px] text-[#5B6474] dark:border-[#232836] dark:text-[#8A91A3]">
                No labelled parts on this drawing yet. Generate an F13 diagram in Products or click Redraw in Answer.
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                {partLabels.map((lbl, idx) => {
                  const isActive = activeHighlight?.toLowerCase() === lbl.text.toLowerCase();
                  return (
                    <button
                      key={lbl.id}
                      type="button"
                      data-testid={`highlight-part-${lbl.id}`}
                      aria-pressed={isActive}
                      title={`Point to ${lbl.text}${idx < 9 ? ` (Key ${idx + 1})` : ''}`}
                      onClick={() => onHighlightPartChip(lbl)}
                      className={`flex min-h-[42px] items-center justify-between gap-2 rounded-[10px] border px-2.5 py-2 text-left text-[12px] font-medium cursor-pointer ${
                        isActive
                          ? 'border-[#14B8A6] bg-[#14B8A6]/15 font-semibold text-[#0F1218] cohost-active-glow dark:text-[#E8EAF0]'
                          : 'border-[#E4E7EC] bg-[#F6F7F9]/70 text-[#0F1218] hover:border-[#14B8A6]/60 dark:border-[#232836] dark:bg-[#181C25] dark:text-[#E8EAF0]'
                      }`}
                    >
                      <span className="flex min-w-0 items-center gap-1.5">
                        <Crosshair
                          className={`h-3.5 w-3.5 shrink-0 ${
                            isActive ? 'text-[#14B8A6]' : 'text-[#5B6474] dark:text-[#8A91A3]'
                          }`}
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                        <span className="truncate">{lbl.text}</span>
                      </span>
                      {idx < 9 && <span className="cohost-kbd shrink-0">{idx + 1}</span>}
                    </button>
                  );
                })}
              </div>
            )}

            <p className="text-[11px] text-[#5B6474] dark:text-[#8A91A3]">
              Press <span className="cohost-kbd">1</span>–<span className="cohost-kbd">9</span> or tap any part to pulse the teal ring and speak a grounded explanation.
            </p>
          </div>
        )}

        {/* TAB 3: VOICE (6 LANGUAGES + SPEAK LIVE + 30 S TOUR + HOLD-V SAY IT, SEE IT) */}
        {activeTab === 'voice' && (
          <div data-testid="cohost-panel-voice" className="space-y-3.5">
            {/* 6 Languages */}
            <div className="space-y-1.5">
              <span className="block text-[12px] font-medium text-[#5B6474] dark:text-[#8A91A3]">
                Voice &amp; answer language
              </span>
              <div className="grid grid-cols-6 gap-1">
                {APP_CONFIG.languages.map((lang) => {
                  const active = activeLang === lang.code;
                  return (
                    <button
                      key={lang.code}
                      type="button"
                      data-testid={`voice-lang-${lang.code}`}
                      aria-pressed={active}
                      title={lang.label}
                      onClick={() => onChangeLang(lang.code)}
                      className={`h-8 rounded-[8px] font-mono-tabular text-[11px] font-semibold uppercase cursor-pointer ${
                        active
                          ? 'bg-[#14B8A6] text-[#0B0D12]'
                          : 'border border-[#E4E7EC] bg-[#F6F7F9] text-[#5B6474] hover:border-[#14B8A6] hover:text-[#0F1218] dark:border-[#232836] dark:bg-[#181C25] dark:text-[#8A91A3] dark:hover:text-[#E8EAF0]'
                      }`}
                    >
                      {lang.code}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Speak Live Text Box + Primary/Secondary Buttons */}
            <form onSubmit={handleVoiceSubmit} className="space-y-2.5">
              <textarea
                rows={3}
                data-testid="voice-description-input"
                aria-label="Custom voice description to speak live"
                value={voiceInput}
                onChange={(e) => setVoiceInput(e.target.value)}
                maxLength={240}
                placeholder={`Type any ${activeProduct.name} callout to speak live…`}
                className="w-full rounded-[10px] border border-[#E4E7EC] bg-[#F6F7F9] px-3 py-2 text-[13px] text-[#0F1218] placeholder:text-[#5B6474] focus:border-[#14B8A6] focus:outline-none dark:border-[#232836] dark:bg-[#0B0D12] dark:text-[#E8EAF0] dark:placeholder:text-[#8A91A3]"
              />

              <div className="flex items-center gap-2">
                <button
                  type="submit"
                  data-testid="voice-speak-custom-btn"
                  disabled={!voiceInput.trim() || isSpeaking}
                  className="inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-[10px] bg-[#14B8A6] px-3 text-[13px] font-semibold text-[#0B0D12] whitespace-nowrap hover:bg-[#0D9488] disabled:opacity-45 cursor-pointer"
                >
                  <Volume2 className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                  <span>{isSpeaking ? 'Speaking…' : 'Speak live'}</span>
                </button>

                <button
                  type="button"
                  data-testid="cohost-tour-btn"
                  title="30-second audio tour stepping through every product part"
                  onClick={onToggleAudioTour}
                  className={`inline-flex h-10 shrink-0 items-center gap-1.5 rounded-[10px] border px-3 text-[12px] font-semibold whitespace-nowrap cursor-pointer ${
                    isTourRunning
                      ? 'border-[#EF4444]/50 bg-[#EF4444]/15 text-[#EF4444]'
                      : 'border-[#E4E7EC] bg-white text-[#0F1218] hover:border-[#14B8A6] dark:border-[#232836] dark:bg-[#181C25] dark:text-[#E8EAF0]'
                  }`}
                >
                  <Headphones className="h-4 w-4 text-[#14B8A6]" strokeWidth={1.75} aria-hidden="true" />
                  <span>{isTourRunning ? 'Stop tour' : '30 s tour'}</span>
                </button>
              </div>
            </form>

            {/* Gradium Audio Waveform Status */}
            <div className="flex items-center justify-between rounded-[10px] border border-[#E4E7EC] bg-[#F6F7F9]/80 px-3 py-2 dark:border-[#232836] dark:bg-[#0B0D12]/60">
              <div className="flex items-center gap-2">
                <div className="flex h-4 items-center gap-0.5" aria-hidden="true">
                  {[0, 1, 2, 3, 4].map((i) => (
                    <span
                      key={i}
                      style={{
                        animationDelay: `${i * 110}ms`,
                        height: isSpeaking ? '14px' : '4px',
                      }}
                      className={`w-1 rounded-full bg-[#14B8A6] transition-all ${
                        isSpeaking ? 'cohost-wave-bar' : 'opacity-40'
                      }`}
                    />
                  ))}
                </div>
                <span className="text-[11px] text-[#5B6474] dark:text-[#8A91A3]">
                  {isSpeaking ? 'Playing on stream' : 'Voice ready'}
                </span>
              </div>
              <span className="font-mono-tabular text-[10px] font-medium text-[#14B8A6]">
                Gradium
              </span>
            </div>

            {/* Hold-V: Say it, see it (Voice-to-F13 Drawing) */}
            <div className="space-y-2 border-t border-[#E4E7EC] pt-3 dark:border-[#232836]">
              <div className="flex items-center justify-between">
                <span className="text-[12px] font-semibold text-[#0F1218] dark:text-[#E8EAF0]">
                  Say it, see it
                </span>
                <span className="cohost-kbd">Hold V</span>
              </div>

              <button
                type="button"
                data-testid="say-it-see-it-btn"
                disabled={!sayItSupported}
                onPointerDown={onStartSayItSeeIt}
                onPointerUp={onStopSayItSeeIt}
                onPointerLeave={() => {
                  if (isSayItListening) onStopSayItSeeIt();
                }}
                className={`flex h-10 w-full items-center justify-center gap-2 rounded-[10px] border text-[12px] font-semibold cursor-pointer disabled:opacity-45 ${
                  isSayItListening
                    ? 'border-[#EF4444] bg-[#EF4444]/15 text-[#EF4444]'
                    : 'border-[#E4E7EC] bg-white text-[#0F1218] hover:border-[#14B8A6] dark:border-[#232836] dark:bg-[#181C25] dark:text-[#E8EAF0]'
                }`}
              >
                <Mic
                  className={`h-4 w-4 ${isSayItListening ? 'animate-pulse text-[#EF4444]' : 'text-[#14B8A6]'}`}
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <span>
                  {!sayItSupported
                    ? 'Speech recognition unavailable in this browser'
                    : isSayItListening
                      ? 'Listening… release to draw with F13'
                      : 'Hold to describe a part or diagram'}
                </span>
              </button>

              {sayItTranscript && (
                <p
                  data-testid="say-it-transcript"
                  className="rounded-[10px] border border-[#14B8A6]/35 bg-[#14B8A6]/8 px-2.5 py-1.5 font-mono-tabular text-[11px] text-[#0F1218] dark:text-[#E8EAF0]"
                >
                  “{sayItTranscript}”
                </p>
              )}
            </div>
          </div>
        )}

        {/* TAB 4: CAMERA AI (1 FPS GEMINI VISION) */}
        {activeTab === 'camera' && (
          <div data-testid="cohost-panel-camera" className="space-y-3.5">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-[14px] font-bold text-[#0F1218] dark:text-[#E8EAF0]">
                Camera AI
              </h2>
              <span className="font-mono-tabular text-[11px] text-[#5B6474] dark:text-[#8A91A3]">
                ≤ 1 FPS · 768 px
              </span>
            </div>

            {cameraReconnecting && (
              <div className="flex items-center gap-1.5 text-[11px] text-[#F5B544]">
                <span className="h-2 w-2 rounded-full bg-[#F5B544]" aria-hidden="true" />
                <span>Refreshing vision session…</span>
              </div>
            )}

            {suggestedSwitchProduct && (
              <div
                data-testid="camera-switch-banner"
                className="flex items-center justify-between gap-2 rounded-[10px] border border-[#14B8A6] bg-[#14B8A6]/12 px-3 py-2 text-[12px]"
              >
                <span className="text-[#0F1218] dark:text-[#E8EAF0]">
                  Detected <strong>{suggestedSwitchProduct.name}</strong>.
                  {autoPinSecondsLeft !== null ? ` Pinning in ${autoPinSecondsLeft}s…` : ' Pin it?'}
                </span>
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={() => onAcceptSwitchProduct(suggestedSwitchProduct.id)}
                    className="rounded-[8px] bg-[#14B8A6] px-2 py-1 text-[11px] font-semibold text-[#0B0D12] cursor-pointer"
                  >
                    Pin
                  </button>
                  <button
                    type="button"
                    aria-label="Dismiss product switch suggestion"
                    onClick={onDismissSwitchProduct}
                    className="rounded-[8px] p-1 text-[#5B6474] hover:text-[#0F1218] dark:text-[#8A91A3] cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            )}

            <div className="flex items-center gap-3 rounded-[12px] border border-[#E4E7EC] bg-[#F6F7F9]/80 p-3 dark:border-[#232836] dark:bg-[#0B0D12]/60">
              <div className="h-16 w-16 shrink-0 overflow-hidden rounded-[10px] border border-[#E4E7EC] bg-white dark:border-[#232836] dark:bg-[#12151C]">
                {latestThumbUrl ? (
                  <img
                    src={latestThumbUrl}
                    alt="Latest camera AI frame"
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center">
                    <Camera className="h-5 w-5 text-[#8A91A3]/60" strokeWidth={1.75} aria-hidden="true" />
                  </div>
                )}
              </div>

              <div className="min-w-0 flex-1 space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-[12px]">
                  <span className="truncate font-semibold text-[#0F1218] dark:text-[#E8EAF0]">
                    {detectedProduct ? detectedProduct.name : cameraAiOn ? 'Watching stream…' : 'Paused'}
                  </span>
                  <span className="font-mono-tabular text-[11px] font-semibold text-[#14B8A6]">
                    {cameraReading ? `${Math.round(cameraReading.confidence * 100)}%` : '0%'}
                  </span>
                </div>

                <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#E4E7EC] dark:bg-[#232836]">
                  <div
                    className="h-full rounded-full bg-[#14B8A6] transition-all duration-200"
                    style={{ width: `${Math.round((cameraReading?.confidence ?? 0) * 100)}%` }}
                  />
                </div>

                <p className="truncate text-[11px] text-[#5B6474] dark:text-[#8A91A3]">
                  Part in view:{' '}
                  <span className="font-medium text-[#0F1218] dark:text-[#E8EAF0]">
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
              className={`flex h-10 w-full items-center justify-center gap-2 rounded-[10px] text-[13px] font-semibold cursor-pointer ${
                cameraAiOn
                  ? 'border border-[#14B8A6] bg-[#14B8A6]/15 text-[#14B8A6]'
                  : 'bg-[#14B8A6] text-[#0B0D12] hover:bg-[#0D9488]'
              }`}
            >
              {cameraAiOn ? (
                <>
                  <Pause className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                  <span>Pause camera AI</span>
                </>
              ) : (
                <>
                  <Play className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                  <span>Start camera AI</span>
                </>
              )}
            </button>

            <p className="text-[11px] leading-relaxed text-[#5B6474] dark:text-[#8A91A3]">
              Frames are only sent to Gemini Vision while this toggle is on; nothing is saved or recorded.
            </p>
          </div>
        )}
      </div>
    </aside>
  );
}
