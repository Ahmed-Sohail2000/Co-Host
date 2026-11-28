/**
 * Co-Host Control Column (360px Right Rail on Desktop, Stacked on Mobile)
 *
 * Feature Overview:
 * Houses the host's live AI co-pilot controls styled in Daylight Light Mode
 * (with Studio Dark Mode parity):
 * 1. **Auto Co-Host Level** (`Off` | `Assist` | `Auto`) with 3s auto-publish countdown.
 * 2. **Answer Composer** with Tavily web spec scraper, 30s Audio Tour (`T`),
 *    editable draft answer, target SVG part picker, and Gradium voice trigger.
 * 3. **Scene-Graph Part Chips** for one-tap spotlight + Gradium explanation.
 * 4. **Camera Co-Host Panel** (1 FPS Gemini Vision product & part tracking).
 *
 * Use Cases:
 * - Reviewing or auto-sending grounded answers with zero hallucinated prices.
 * - Direct one-tap part spotlighting and Gradium voice guidance during a show.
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
  Pause,
  Play,
  Send,
  SkipForward,
  Sparkles,
  Volume2,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import type {
  AutoCohostLevel,
  CameraWatchResult,
  ChatDraftAnswer,
  LiveChatMessage,
  Product,
  SceneLabel,
} from '../types/cohost';
import { logFunctionCall } from '../utils/logger';

interface CoHostColumnProps {
  activeProduct: Product;
  products: Product[];
  partLabels: SceneLabel[];
  activeHighlight: string | null;
  autoLevel: AutoCohostLevel;
  selectedMessage: LiveChatMessage | null;
  draft: ChatDraftAnswer | null;
  autoSendSecondsLeft: number | null;
  isScrapingTavily: boolean;
  isSpeaking: boolean;
  isTourRunning: boolean;
  cameraAiOn: boolean;
  cameraReconnecting: boolean;
  latestThumbUrl: string | null;
  cameraReading: CameraWatchResult | null;
  suggestedSwitchProduct: Product | null;
  autoPinSecondsLeft: number | null;
  onChangeAutoLevel: (level: AutoCohostLevel) => void;
  onCancelAutoSend: () => void;
  onUpdateDraft: (next: ChatDraftAnswer) => void;
  onShowComposerOnStream: () => void;
  onSpeakComposer: () => void;
  onSkipComposer: () => void;
  onHighlightPartChip: (label: SceneLabel) => void;
  onScrapeTavily: () => void;
  onToggleAudioTour: () => void;
  onToggleCameraAi: () => void;
  onAcceptSwitchProduct: (productId: string) => void;
  onDismissSwitchProduct: () => void;
}

/**
 * Render the 360px right Co-Host column.
 *
 * @param props - Composer draft, part labels, Auto Co-Host level, and Camera AI state.
 * @returns Daylight/Dark Co-Host column.
 */
export function CoHostColumn({
  activeProduct,
  products,
  partLabels,
  activeHighlight,
  autoLevel,
  selectedMessage,
  draft,
  autoSendSecondsLeft,
  isScrapingTavily,
  isSpeaking,
  isTourRunning,
  cameraAiOn,
  cameraReconnecting,
  latestThumbUrl,
  cameraReading,
  suggestedSwitchProduct,
  autoPinSecondsLeft,
  onChangeAutoLevel,
  onCancelAutoSend,
  onUpdateDraft,
  onShowComposerOnStream,
  onSpeakComposer,
  onSkipComposer,
  onHighlightPartChip,
  onScrapeTavily,
  onToggleAudioTour,
  onToggleCameraAi,
  onAcceptSwitchProduct,
  onDismissSwitchProduct,
}: CoHostColumnProps) {
  const [isEditing, setIsEditing] = useState(false);

  useEffect(() => {
    setIsEditing(false);
  }, [selectedMessage?.id]);

  const detectedProduct = cameraReading?.productId
    ? products.find((p) => p.id === cameraReading.productId) ?? null
    : null;

  return (
    <aside
      aria-label="Co-Host answer composer and controls"
      data-testid="cohost-column"
      className="flex flex-col gap-3"
    >
      {/* 1. Auto Co-Host Level Selector */}
      <section className="cohost-glass p-3.5">
        <div className="flex items-center justify-between gap-2">
          <span className="font-display text-xs font-bold text-slate-900 dark:text-white">
            Auto Co-Host
          </span>
          <div
            role="group"
            aria-label="Auto co-host level"
            className="flex items-center rounded-xl border border-slate-200 bg-slate-100/90 p-0.5 text-[11px] dark:border-white/10 dark:bg-black/45"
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
                className={`min-h-[28px] rounded-lg px-2.5 font-semibold capitalize transition-colors cursor-pointer ${
                  autoLevel === lvl
                    ? 'bg-teal-600 text-white shadow-sm dark:bg-[#19E3C4] dark:text-slate-950'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                }`}
              >
                {lvl}
              </button>
            ))}
          </div>
        </div>
        <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
          {autoLevel === 'off' && 'Manual: nothing goes on stream until you click Show.'}
          {autoLevel === 'assist' && 'Assist: Gemini drafts answers; press Show or Enter to broadcast.'}
          {autoLevel === 'auto' && 'Auto: safe answers ≥ 80% confidence air after a 3s countdown.'}
        </p>

        {autoSendSecondsLeft !== null && (
          <div
            data-testid="auto-send-countdown"
            className="mt-2.5 flex items-center justify-between gap-2 rounded-xl border border-teal-400/50 bg-teal-50 px-3 py-2 text-xs dark:border-[#19E3C4]/40 dark:bg-[#19E3C4]/12"
          >
            <span className="font-semibold text-teal-800 dark:text-[#19E3C4]">
              Going live in <span className="font-mono-tabular">{autoSendSecondsLeft}s</span>…
            </span>
            <button
              type="button"
              onClick={onCancelAutoSend}
              className="rounded-lg bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-slate-800 dark:bg-black/50 dark:hover:bg-black/80 cursor-pointer"
            >
              Cancel
            </button>
          </div>
        )}
      </section>

      {/* 2. Answer Composer */}
      <section aria-label="Answer composer" className="cohost-glass p-3.5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display text-sm font-bold text-slate-900 dark:text-white">
            Answer Composer
          </h2>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              data-testid="cohost-tavily-btn"
              onClick={onScrapeTavily}
              disabled={isScrapingTavily}
              title="Scrape live product specs via Tavily"
              className="inline-flex min-h-[28px] items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-white/10 dark:bg-white/5 dark:text-slate-200 dark:hover:bg-white/10 cursor-pointer"
            >
              {isScrapingTavily ? (
                <Loader2 className="h-3 w-3 animate-spin text-amber-600 dark:text-[#FFB020]" aria-hidden="true" />
              ) : (
                <Globe className="h-3 w-3 text-amber-600 dark:text-[#FFB020]" aria-hidden="true" />
              )}
              <span>Tavily</span>
            </button>
            <button
              type="button"
              data-testid="cohost-tour-btn"
              title="Start or stop 30-second Gradium audio description tour (T)"
              onClick={onToggleAudioTour}
              className={`inline-flex min-h-[28px] items-center gap-1 rounded-lg border px-2 text-[11px] font-semibold cursor-pointer ${
                isTourRunning
                  ? 'border-rose-400 bg-rose-50 text-rose-700 dark:border-[#FF4D5E]/50 dark:bg-[#FF4D5E]/20 dark:text-[#FF4D5E]'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-white/10 dark:bg-white/5 dark:text-slate-200 dark:hover:bg-white/10'
              }`}
            >
              <Headphones className="h-3 w-3" aria-hidden="true" />
              <span>{isTourRunning ? 'Stop Tour' : '30s Tour'}</span>
            </button>
          </div>
        </div>

        {!selectedMessage || !draft ? (
          <div className="mt-3 rounded-xl border border-dashed border-slate-300 bg-slate-50/80 p-4 text-center text-xs text-slate-500 dark:border-white/10 dark:bg-black/25 dark:text-slate-400">
            <Sparkles className="mx-auto h-5 w-5 text-teal-600/60 dark:text-[#19E3C4]/60" aria-hidden="true" />
            <p className="mt-1.5">
              Select a viewer question from Chat or run Demo Chat to draft a grounded answer.
            </p>
          </div>
        ) : (
          <div className="mt-3 space-y-2.5" data-testid="composer-active">
            {/* Selected Question */}
            <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 dark:border-white/8 dark:bg-black/35">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-semibold text-teal-700 dark:text-[#19E3C4]">
                  @{selectedMessage.user}
                </span>
                <span className="font-mono-tabular text-slate-500 dark:text-slate-400">
                  {Math.round(draft.confidence * 100)}% conf
                </span>
              </div>
              <p className="mt-0.5 text-xs text-slate-800 dark:text-slate-200">{selectedMessage.text}</p>
            </div>

            {/* Draft Answer (View or Edit) */}
            <div>
              <div className="mb-1 flex items-center justify-between text-[11px]">
                <span className="font-medium text-slate-500 dark:text-slate-400">Draft answer</span>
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
                  <span className="text-slate-500 dark:text-slate-400">
                    {draft.needsSeller ? 'needs seller confirmation' : 'seller info'}
                  </span>
                )}
              </div>

              {isEditing ? (
                <textarea
                  aria-label="Edit draft answer"
                  value={draft.answer}
                  onChange={(e) => onUpdateDraft({ ...draft, answer: e.target.value.slice(0, 140) })}
                  rows={2}
                  maxLength={140}
                  className="w-full rounded-xl border border-teal-500 bg-white px-3 py-2 text-xs text-slate-900 dark:border-[#19E3C4]/50 dark:bg-black/60 dark:text-white"
                />
              ) : (
                <p
                  data-testid="composer-draft-text"
                  className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs leading-relaxed text-slate-900 dark:border-white/10 dark:bg-white/[0.04] dark:text-white"
                >
                  {draft.answer || 'No draft text yet — click Edit to write an answer.'}
                </p>
              )}
            </div>

            {/* Target SVG Part Selector */}
            <div className="flex items-center gap-2">
              <label htmlFor="composer-part-select" className="text-[11px] text-slate-500 dark:text-slate-400">
                Spotlight part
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
                className="min-h-[32px] min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-2 text-xs text-slate-900 dark:border-white/10 dark:bg-black/50 dark:text-slate-100"
              >
                <option value="">None (card only)</option>
                {partLabels.map((lbl) => (
                  <option key={lbl.id} value={lbl.text}>
                    {lbl.text}
                  </option>
                ))}
              </select>
            </div>

            {/* Composer Action Row */}
            <div className="flex flex-wrap items-center gap-1.5 pt-1">
              <button
                type="button"
                data-testid="composer-show-btn"
                onClick={onShowComposerOnStream}
                className="inline-flex min-h-[38px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-teal-600 px-3 text-xs font-extrabold text-white whitespace-nowrap hover:bg-teal-700 dark:bg-[#19E3C4] dark:text-slate-950 dark:hover:opacity-90 cursor-pointer"
              >
                <Send className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Show on stream</span>
              </button>

              <button
                type="button"
                aria-label="Edit draft answer"
                onClick={() => setIsEditing((v) => !v)}
                className={`inline-flex min-h-[38px] items-center gap-1 rounded-xl border px-2.5 text-xs font-medium cursor-pointer ${
                  isEditing
                    ? 'border-teal-600 bg-teal-50 text-teal-800 dark:border-[#19E3C4] dark:bg-[#19E3C4]/15 dark:text-[#19E3C4]'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-white/10 dark:bg-white/5 dark:text-slate-200 dark:hover:bg-white/10'
                }`}
              >
                <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Edit</span>
              </button>

              <button
                type="button"
                aria-label="Speak answer with Gradium voice"
                disabled={isSpeaking || !draft.answer.trim()}
                onClick={onSpeakComposer}
                className="inline-flex min-h-[38px] items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40 dark:border-white/10 dark:bg-white/5 dark:text-slate-200 dark:hover:bg-white/10 cursor-pointer"
              >
                <Volume2 className="h-3.5 w-3.5 text-teal-600 dark:text-[#19E3C4]" aria-hidden="true" />
                <span>Speak</span>
              </button>

              <button
                type="button"
                aria-label="Skip selected question"
                onClick={onSkipComposer}
                className="inline-flex min-h-[38px] items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:border-white/10 dark:bg-white/5 dark:text-slate-400 dark:hover:bg-white/10 dark:hover:text-white cursor-pointer"
              >
                <SkipForward className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Skip</span>
              </button>
            </div>
          </div>
        )}
      </section>

      {/* 3. Scene-Graph Part Chips (Instant Spotlight + Gradium Voice) */}
      <section aria-label="Product part chips" className="cohost-glass p-3.5">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-display text-xs font-bold text-slate-900 dark:text-white">
            Part Chips · {activeProduct.name}
          </h3>
          <span className="font-mono-tabular text-[11px] text-slate-500 dark:text-slate-400">
            {partLabels.length} labels
          </span>
        </div>

        {partLabels.length === 0 ? (
          <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
            Pin a product with an F13 SVG to spotlight parts live.
          </p>
        ) : (
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {partLabels.map((lbl) => {
              const isActive = activeHighlight?.toLowerCase() === lbl.text.toLowerCase();
              return (
                <button
                  key={lbl.id}
                  type="button"
                  data-testid={`highlight-part-${lbl.id}`}
                  aria-pressed={isActive}
                  onClick={() => onHighlightPartChip(lbl)}
                  className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-xl px-2.5 text-xs font-semibold transition-colors cursor-pointer ${
                    isActive
                      ? 'bg-teal-600 text-white shadow-sm dark:bg-[#19E3C4] dark:text-slate-950'
                      : 'border border-slate-200 bg-slate-50 text-slate-700 hover:border-teal-400 hover:bg-teal-50/70 hover:text-teal-900 dark:border-white/10 dark:bg-white/5 dark:text-slate-200 dark:hover:border-[#19E3C4]/50 dark:hover:text-white'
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

      {/* 4. Camera Co-Host Panel */}
      <section aria-label="Camera co-host" className="cohost-glass p-3.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Camera className="h-4 w-4 text-teal-600 dark:text-[#19E3C4]" aria-hidden="true" />
            <h3 className="font-display text-xs font-bold text-slate-900 dark:text-white">
              Camera Co-Host
            </h3>
          </div>
          {cameraReconnecting && (
            <span className="inline-flex items-center gap-1.5 text-[11px] text-amber-700 dark:text-[#FFB020]">
              <span className="h-2 w-2 rounded-full bg-amber-500 dark:bg-[#FFB020]" aria-hidden="true" />
              <span>reconnecting</span>
            </span>
          )}
        </div>

        {suggestedSwitchProduct && (
          <div
            data-testid="camera-switch-banner"
            className="mt-2.5 flex items-center justify-between gap-2 rounded-xl border border-teal-400 bg-teal-50 px-3 py-2 text-xs dark:border-[#19E3C4]/50 dark:bg-[#19E3C4]/15"
          >
            <span className="text-slate-800 dark:text-slate-100">
              Looks like you&apos;re showing{' '}
              <strong className="text-slate-950 dark:text-white">{suggestedSwitchProduct.name}</strong>.
              {autoPinSecondsLeft !== null ? ` Pinning in ${autoPinSecondsLeft}s…` : ' Pin it?'}
            </span>
            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                onClick={() => onAcceptSwitchProduct(suggestedSwitchProduct.id)}
                className="rounded-lg bg-teal-600 px-2.5 py-1 text-[11px] font-bold text-white dark:bg-[#19E3C4] dark:text-slate-950 cursor-pointer"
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

        <div className="mt-2.5 flex items-center gap-3">
          <div className="h-16 w-16 shrink-0 overflow-hidden rounded-xl border border-slate-200 bg-slate-100 dark:border-white/10 dark:bg-black/50">
            {latestThumbUrl ? (
              <img
                src={latestThumbUrl}
                alt="Latest camera co-host frame"
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover"
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center text-[10px] font-mono-tabular text-slate-400 dark:text-slate-500">
                768px
              </div>
            )}
          </div>

          <div className="min-w-0 flex-1 space-y-1.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="truncate font-semibold text-slate-900 dark:text-white">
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

            <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
              Part in view:{' '}
              <span className="font-medium text-slate-800 dark:text-slate-200">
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
          className={`mt-3 flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-xl border text-xs font-bold transition-colors cursor-pointer ${
            cameraAiOn
              ? 'border-teal-500/40 bg-teal-50 text-teal-800 hover:bg-teal-100 dark:border-white/15 dark:bg-white/10 dark:text-white dark:hover:bg-white/15'
              : 'border-slate-200 bg-slate-100 text-slate-800 hover:bg-slate-200 dark:border-white/10 dark:bg-white/8 dark:text-slate-200 dark:hover:bg-white/12'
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

        <p className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
          Frames go to Gemini only while this is on; nothing is stored.
        </p>
      </section>
    </aside>
  );
}
