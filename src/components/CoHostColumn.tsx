/**
 * Co-Host Control Panel for Co-Host Studio (`src/components/CoHostColumn.tsx`)
 *
 * Feature Overview:
 * Right studio column organized into 4 full-height tabs whose body scrolls
 * strictly inside the tab viewport (never overlapping or tucking under tabs):
 * 1. **Answer**: Grounded Gemini Answer Composer with confidence chip, source tag,
 *    spotlight selector, `Show on stream ⏎` button, plus a dedicated
 *    **"Live web specs & F13 redraw"** card explaining Tavily + F13 with 4 live
 *    progress steps (`Searching → Writing request → Drawing (timer) → Done`) and
 *    verified source domains.
 * 2. **Parts**: Equal-height 2-column grid of part rows showing hotkey (`1–9`),
 *    part name, per-part question count, click-to-point, and a small `"Detach"`
 *    icon toggle per part.
 * 3. **Voice**: Clean single vertical column (`flex-col gap-3`, zero absolute
 *    positioning): 6 language chips → text box → `Speak live` + `30 s tour` side
 *    by side → Gradium bar → Hold-`V` `"Say it, see it"` button.
 * 4. **Camera AI**: 768 px frame preview, detected product + confidence bar,
 *    auto-switch banner, and 1 FPS Gemini Vision toggle.
 *
 * Live Show Use Cases:
 * - Reviewing or auto-airing viewer Q&A while verifying specs live with Tavily.
 * - Pointing to or detaching individual parts from the Parts grid.
 * - Speaking in 6 languages with Gradium or drawing live by voice (`Hold V`).
 *
 * Inputs / Outputs:
 * - Receives active product, part labels, per-part question counts, detached
 *   part map, scrape progress step/timer, composer draft, voice & Camera AI state.
 *
 * Partners Used:
 * - Gemini, Gradium, Tavily, F13 Espresso, ClickHouse (part question counts).
 */

import {
  Camera,
  CheckCircle2,
  Crosshair,
  Edit3,
  ExternalLink,
  Globe,
  Headphones,
  Link2,
  Loader2,
  Mic,
  Pause,
  Play,
  Send,
  SkipForward,
  Sparkles,
  Unlink2,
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
  PartOffset,
  Product,
  SceneLabel,
  SupportedLang,
} from '../types/cohost';

export type CoHostPanelTab = 'answer' | 'parts' | 'voice' | 'camera';

export type WebRedrawStep = 'idle' | 'searching' | 'curating' | 'drawing' | 'done';

interface CoHostColumnProps {
  activeProduct: Product;
  products: Product[];
  partLabels: SceneLabel[];
  partQuestionCounts: Record<string, number>;
  detachedParts: Record<string, PartOffset>;
  activeHighlight: string | null;
  activeLang: SupportedLang;
  selectedMessage: LiveChatMessage | null;
  draft: ChatDraftAnswer | null;
  autoSendSecondsLeft: number | null;
  isScrapingTavily: boolean;
  isGeneratingSvgFromScrape: boolean;
  scrapeStageLabel: string | null;
  webRedrawStep: WebRedrawStep;
  webRedrawElapsedSec: number;
  webRedrawSources: string[];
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
  onToggleDetachSinglePart: (label: SceneLabel) => void;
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
 * Render the 4-tab Co-Host Studio right control column with zero overlaps.
 *
 * @param props - Composer, parts grid, voice controls, Camera AI, and handlers.
 * @returns Right column `<aside>` panel.
 */
export function CoHostColumn({
  activeProduct,
  products,
  partLabels,
  partQuestionCounts,
  detachedParts,
  activeHighlight,
  activeLang,
  selectedMessage,
  draft,
  autoSendSecondsLeft,
  isScrapingTavily,
  isGeneratingSvgFromScrape,
  webRedrawStep,
  webRedrawElapsedSec,
  webRedrawSources,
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
  onToggleDetachSinglePart,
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

  const stepOrder: Array<{ id: WebRedrawStep; label: string }> = [
    { id: 'searching', label: 'Searching' },
    { id: 'curating', label: 'Writing request' },
    {
      id: 'drawing',
      label: webRedrawStep === 'drawing' ? `Drawing (${webRedrawElapsedSec}s)` : 'Drawing',
    },
    { id: 'done', label: 'Done' },
  ];
  const activeStepIdx = stepOrder.findIndex((s) => s.id === webRedrawStep);
  const displayedSources =
    webRedrawSources.length > 0 ? webRedrawSources : activeProduct.webSources ?? [];

  return (
    <aside
      aria-label="Co-Host control panel"
      data-testid="cohost-column"
      className="cohost-panel flex h-full min-h-0 flex-col overflow-hidden"
    >
      {/* Top 4-Tab Bar (Fixed Header — Content Never Scrolls Under) */}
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
                className={`flex h-9 items-center justify-center gap-1 rounded-[8px] px-1 font-medium whitespace-nowrap md:h-8 cursor-pointer ${
                  active
                    ? 'bg-[#14B8A6] font-semibold text-[#0B0D12]'
                    : 'text-[#5B6474] hover:text-[#0F1218] dark:text-[#8A91A3] dark:hover:text-[#E8EAF0]'
                }`}
              >
                <span className="truncate">{tab.label}</span>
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

        {/* Auto-Send Countdown Strip */}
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

      {/* Tab Body — Scrolls Strictly Inside This Container */}
      <div className="flex-1 min-h-0 overflow-y-auto p-3.5">
        {/* TAB 1: ANSWER COMPOSER + DEDICATED WEB SPECS & F13 REDRAW CARD */}
        {activeTab === 'answer' && (
          <div data-testid="cohost-panel-answer" className="flex flex-col gap-3.5">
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
                <div className="rounded-[12px] border border-dashed border-[#E4E7EC] bg-[#F6F7F9]/70 px-4 py-5 text-center dark:border-[#232836] dark:bg-[#0B0D12]/50">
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

            {/* Dedicated Card: Live web specs & F13 redraw */}
            <div
              data-testid="web-specs-redraw-card"
              className="space-y-2.5 rounded-[12px] border border-[#E4E7EC] bg-[#F6F7F9]/75 p-3 dark:border-[#232836] dark:bg-[#0B0D12]/60"
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-display text-[13px] font-bold text-[#0F1218] dark:text-[#E8EAF0]">
                  Live web specs &amp; F13 redraw
                </h3>
                <span className="font-mono-tabular text-[10px] font-semibold text-[#14B8A6]">
                  Tavily + F13
                </span>
              </div>

              <p className="text-[11px] leading-snug text-[#5B6474] dark:text-[#8A91A3]">
                Search the web for specs (Tavily), then redraw the product with F13 using those specs.
              </p>

              <form onSubmit={handleScrapeDrawSubmit} className="flex items-center gap-1.5">
                <input
                  type="text"
                  data-testid="scrape-svg-query-input"
                  aria-label="Product name to verify specs or redraw F13 SVG"
                  value={scrapeQuery}
                  onChange={(e) => setScrapeQuery(e.target.value)}
                  placeholder="Product name or model…"
                  className="h-9 min-w-0 flex-1 rounded-[9px] border border-[#E4E7EC] bg-white px-2.5 text-[12px] text-[#0F1218] dark:border-[#232836] dark:bg-[#12151C] dark:text-[#E8EAF0]"
                />
                <button
                  type="button"
                  data-testid="cohost-tavily-btn"
                  title="Search web specs via Tavily"
                  disabled={isScrapingTavily || isGeneratingSvgFromScrape}
                  onClick={onScrapeTavily}
                  className="inline-flex h-9 shrink-0 items-center gap-1 rounded-[9px] border border-[#E4E7EC] bg-white px-2.5 text-[12px] font-medium text-[#0F1218] hover:border-[#14B8A6] disabled:opacity-45 dark:border-[#232836] dark:bg-[#181C25] dark:text-[#E8EAF0] cursor-pointer"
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
                  title="Search specs and redraw product with F13"
                  disabled={isGeneratingSvgFromScrape || isScrapingTavily}
                  className="inline-flex h-9 shrink-0 items-center gap-1 rounded-[9px] bg-[#14B8A6] px-2.5 text-[12px] font-semibold text-[#0B0D12] hover:bg-[#0D9488] disabled:opacity-45 cursor-pointer"
                >
                  {isGeneratingSvgFromScrape ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Wand2 className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                  )}
                  <span>Redraw</span>
                </button>
              </form>

              {/* Progress Steps: Searching -> Writing request -> Drawing (timer) -> Done */}
              {webRedrawStep !== 'idle' && (
                <div
                  data-testid="web-redraw-progress"
                  className="flex flex-wrap items-center gap-1 pt-0.5 text-[10px]"
                >
                  {stepOrder.map((step, i) => {
                    const reached = activeStepIdx >= i;
                    const current = activeStepIdx === i;
                    return (
                      <span
                        key={step.id}
                        className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-mono-tabular ${
                          current
                            ? 'bg-[#14B8A6] font-semibold text-[#0B0D12]'
                            : reached
                              ? 'bg-[#14B8A6]/18 text-[#14B8A6]'
                              : 'bg-[#E4E7EC]/70 text-[#5B6474] dark:bg-[#181C25] dark:text-[#8A91A3]'
                        }`}
                      >
                        {step.label}
                      </span>
                    );
                  })}
                </div>
              )}

              {/* Source Domains Used */}
              {displayedSources.length > 0 && (
                <div className="flex flex-wrap items-center gap-1 pt-0.5">
                  <span className="text-[10px] font-medium text-[#5B6474] dark:text-[#8A91A3]">
                    Sources:
                  </span>
                  {displayedSources.slice(0, 4).map((domain) => (
                    <span
                      key={domain}
                      className="rounded-full border border-[#F5B544]/35 bg-[#F5B544]/10 px-2 py-0.5 font-mono-tabular text-[10px] text-[#F5B544]"
                    >
                      {domain}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 2: PARTS GRID (2-COLUMN EQUAL-HEIGHT ROWS, NUMBER KEY, QUESTION COUNT, DETACH ICON) */}
        {activeTab === 'parts' && (
          <div data-testid="cohost-panel-parts" className="flex flex-col gap-3">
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
                  const off = detachedParts[lbl.id];
                  const isDetached = Boolean(off && (Math.abs(off.dx) > 1 || Math.abs(off.dy) > 1));
                  const qCount = partQuestionCounts[lbl.text.toLowerCase()] ?? 0;

                  return (
                    <div
                      key={lbl.id}
                      data-testid={`part-row-${lbl.id}`}
                      className={`flex h-[56px] items-center justify-between gap-1 rounded-[10px] border px-2 transition-colors ${
                        isActive
                          ? 'border-[#14B8A6] bg-[#14B8A6]/14 cohost-active-glow'
                          : isDetached
                            ? 'border-[#F5B544]/60 bg-[#F5B544]/8'
                            : 'border-[#E4E7EC] bg-[#F6F7F9]/75 hover:border-[#14B8A6]/60 dark:border-[#232836] dark:bg-[#181C25]'
                      }`}
                    >
                      <button
                        type="button"
                        data-testid={`highlight-part-${lbl.id}`}
                        aria-pressed={isActive}
                        title={`Point to ${lbl.text}${idx < 9 ? ` (Key ${idx + 1})` : ''}`}
                        onClick={() => onHighlightPartChip(lbl)}
                        className="flex h-full min-w-0 flex-1 flex-col justify-center text-left cursor-pointer"
                      >
                        <span className="flex min-w-0 items-center gap-1 text-[12px] font-semibold text-[#0F1218] dark:text-[#E8EAF0]">
                          <Crosshair
                            className={`h-3 w-3 shrink-0 ${
                              isActive ? 'text-[#14B8A6]' : 'text-[#5B6474] dark:text-[#8A91A3]'
                            }`}
                            strokeWidth={1.75}
                            aria-hidden="true"
                          />
                          <span className="truncate">{lbl.text}</span>
                        </span>
                        <span className="mt-0.5 flex items-center gap-1.5 font-mono-tabular text-[10px] text-[#5B6474] dark:text-[#8A91A3]">
                          {idx < 9 && <span className="cohost-kbd">{idx + 1}</span>}
                          <span>{qCount} Q</span>
                        </span>
                      </button>

                      <button
                        type="button"
                        data-testid={`detach-part-btn-${lbl.id}`}
                        aria-label={isDetached ? `Attach ${lbl.text}` : `Detach ${lbl.text}`}
                        title={isDetached ? `Attach ${lbl.text}` : `Detach ${lbl.text}`}
                        onClick={() => onToggleDetachSinglePart(lbl)}
                        className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-[7px] border cursor-pointer ${
                          isDetached
                            ? 'border-[#F5B544] bg-[#F5B544] text-[#0B0D12]'
                            : 'border-[#E4E7EC] bg-white text-[#5B6474] hover:border-[#14B8A6] hover:text-[#14B8A6] dark:border-[#232836] dark:bg-[#12151C] dark:text-[#8A91A3]'
                        }`}
                      >
                        {isDetached ? (
                          <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
                        ) : (
                          <Unlink2 className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}

            <p className="text-[11px] text-[#5B6474] dark:text-[#8A91A3]">
              Click a part (or press <span className="cohost-kbd">1</span>–<span className="cohost-kbd">9</span>) to point &amp; speak, or tap the detach icon to pull it off the body.
            </p>
          </div>
        )}

        {/* TAB 3: VOICE (STRICT SINGLE VERTICAL COLUMN, 12px GAPS, ZERO ABSOLUTE POSITIONING) */}
        {activeTab === 'voice' && (
          <div data-testid="cohost-panel-voice" className="flex flex-col gap-3">
            {/* Row 1: 6 Language Chips */}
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
                    className={`h-9 rounded-[8px] font-mono-tabular text-[11px] font-semibold uppercase md:h-8 cursor-pointer ${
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

            {/* Row 2 & 3: Text Box + Side-by-Side Speak Live & 30 s Tour */}
            <form onSubmit={handleVoiceSubmit} className="flex flex-col gap-3">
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

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="submit"
                  data-testid="voice-speak-custom-btn"
                  disabled={!voiceInput.trim() || isSpeaking}
                  className="inline-flex h-10 items-center justify-center gap-1.5 rounded-[10px] bg-[#14B8A6] px-3 text-[13px] font-semibold text-[#0B0D12] whitespace-nowrap hover:bg-[#0D9488] disabled:opacity-45 cursor-pointer"
                >
                  <Volume2 className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                  <span>{isSpeaking ? 'Speaking…' : 'Speak live'}</span>
                </button>

                <button
                  type="button"
                  data-testid="cohost-tour-btn"
                  title="30-second audio tour stepping through every product part"
                  onClick={onToggleAudioTour}
                  className={`inline-flex h-10 items-center justify-center gap-1.5 rounded-[10px] border px-3 text-[12px] font-semibold whitespace-nowrap cursor-pointer ${
                    isTourRunning
                      ? 'border-[#EF4444]/50 bg-[#EF4444]/15 text-[#EF4444]'
                      : 'border-[#E4E7EC] bg-white text-[#0F1218] hover:border-[#14B8A6] dark:border-[#232836] dark:bg-[#181C25] dark:text-[#E8EAF0]'
                  }`}
                >
                  <Headphones className="h-4 w-4 shrink-0 text-[#14B8A6]" strokeWidth={1.75} aria-hidden="true" />
                  <span>{isTourRunning ? 'Stop tour' : '30 s tour'}</span>
                </button>
              </div>
            </form>

            {/* Row 4: Gradium Bar */}
            <div className="flex items-center justify-between rounded-[10px] border border-[#E4E7EC] bg-[#F6F7F9]/80 px-3 py-2.5 dark:border-[#232836] dark:bg-[#0B0D12]/60">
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
                <span className="text-[12px] text-[#5B6474] dark:text-[#8A91A3]">
                  {isSpeaking ? 'Playing on stream' : 'Voice ready'}
                </span>
              </div>
              <span className="font-mono-tabular text-[11px] font-semibold text-[#14B8A6]">
                Gradium
              </span>
            </div>

            {/* Row 5: Hold-V Say it, see it */}
            <button
              type="button"
              data-testid="say-it-see-it-btn"
              disabled={!sayItSupported}
              onPointerDown={onStartSayItSeeIt}
              onPointerUp={onStopSayItSeeIt}
              onPointerLeave={() => {
                if (isSayItListening) onStopSayItSeeIt();
              }}
              className={`flex h-11 w-full items-center justify-between gap-2 rounded-[10px] border px-3 text-[12px] font-semibold cursor-pointer disabled:opacity-45 ${
                isSayItListening
                  ? 'border-[#EF4444] bg-[#EF4444]/15 text-[#EF4444]'
                  : 'border-[#E4E7EC] bg-white text-[#0F1218] hover:border-[#14B8A6] dark:border-[#232836] dark:bg-[#181C25] dark:text-[#E8EAF0]'
              }`}
            >
              <span className="flex min-w-0 items-center gap-2">
                <Mic
                  className={`h-4 w-4 shrink-0 ${
                    isSayItListening ? 'animate-pulse text-[#EF4444]' : 'text-[#14B8A6]'
                  }`}
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <span className="truncate">
                  {!sayItSupported
                    ? 'Speech recognition unavailable'
                    : isSayItListening
                      ? 'Listening… release to draw'
                      : 'Say it, see it'}
                </span>
              </span>
              <span className="cohost-kbd shrink-0">Hold V</span>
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
        )}

        {/* TAB 4: CAMERA AI (1 FPS GEMINI VISION) */}
        {activeTab === 'camera' && (
          <div data-testid="cohost-panel-camera" className="flex flex-col gap-3">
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
