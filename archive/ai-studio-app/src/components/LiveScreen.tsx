/**
 * Live Broadcast Studio Screen for Co-Host Studio (`src/components/LiveScreen.tsx`)
 *
 * Feature Overview:
 * Composes the responsive live studio workspace:
 * - **Desktop (`>= 1100 px`)**: Non-scrolling 3-column broadcast layout
 *   (`LiveChatColumn` | `StagePreview` | `CoHostColumn`) with docked `ShowTray`.
 * - **Mobile (`< 1100 px`, tested at `390×844`)**: Full-width `StagePreview` first,
 *   followed by `>= 44 px` mobile tabs for `Chat | Co-Host | Products`, plus the
 *   swipeable horizontal `ShowTray`.
 *
 * Live Show Use Cases:
 * - Running chat triage, F13 Photo Reveal + detachable parts, 4-tab Co-Host panel,
 *   and Show Tray simultaneously on desktop or cleanly via tabs on mobile.
 *
 * Inputs / Outputs:
 * - Receives live studio state and callbacks from `App.tsx` and routes them cleanly
 *   to `LiveChatColumn`, `StagePreview`, `CoHostColumn`, and `ShowTray`.
 *
 * Partners Used:
 * - Coordinates F13 Espresso, Gemini, Gradium, Tavily, ClickHouse, and Aikido.
 */

import { type MutableRefObject, useState } from 'react';
import type { ProductZonePresetId } from '../config';
import type {
  CameraResolutionId,
  CameraWatchResult,
  ChatDraftAnswer,
  ChatPlatform,
  ChatRole,
  ChatSourceMode,
  LiveChatMessage,
  OverlayCardPayload,
  OverlayPinnedChat,
  OverlayViewConfig,
  Product,
  SceneGraph,
  SceneLabel,
  StageAspect,
  SupportedLang,
} from '../types/cohost';
import { CoHostColumn, type WebRedrawStep } from './CoHostColumn';
import { LiveChatColumn } from './LiveChatColumn';
import { ShowTray } from './ShowTray';
import { StagePreview } from './StagePreview';

type MobileLiveTab = 'chat' | 'cohost' | 'products';

interface LiveScreenProps {
  products: Product[];
  activeProduct: Product;
  activeLang: SupportedLang;
  activeSvg: string;
  overlayVisible: boolean;
  isBroadcastLive: boolean;
  activeHighlight: string | null;
  activeCard: OverlayCardPayload | null;
  pinnedChat: OverlayPinnedChat | null;
  partLabels: SceneLabel[];
  partQuestionCounts: Record<string, number>;
  theme: 'light' | 'dark';
  stageAspect: StageAspect;
  animateBuildKey: number;
  overlayView: OverlayViewConfig;
  photoBlendPct: number;
  zonePreset: ProductZonePresetId;
  zonePresetSeq: number;
  resetEaseActive: boolean;
  detachMode: boolean;
  activePartnerTag: string | null;
  drawingElapsedById: Record<string, number>;
  cameraResolution: CameraResolutionId;
  // Chat props
  chatMessages: LiveChatMessage[];
  selectedMessageId: string | null;
  matchedChatId: string | null;
  chatSourceMode: ChatSourceMode;
  isDemoRunning: boolean;
  isEvaluatingChat: boolean;
  // Co-Host props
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
  // Camera AI props
  cameraAiOn: boolean;
  cameraReconnecting: boolean;
  latestThumbUrl: string | null;
  cameraReading: CameraWatchResult | null;
  suggestedSwitchProduct: Product | null;
  autoPinSecondsLeft: number | null;
  captureFrameRef: MutableRefObject<(() => string | null) | null>;
  toggleCameraRef: MutableRefObject<(() => void) | null>;
  // Show Tray stats
  questionCountsByProduct: Record<string, number>;
  // Handlers
  onChangeCameraResolution: (res: CameraResolutionId) => void;
  onChangeChatSourceMode: (mode: ChatSourceMode) => void;
  onYouTubeViewersUpdate: (count: number | null) => void;
  onChangeLang: (lang: SupportedLang) => void;
  onSelectMessage: (msg: LiveChatMessage) => void;
  onQuickAnswerMessage: (msg: LiveChatMessage) => void;
  onPinChatToStream: (msg: LiveChatMessage) => void;
  onIgnoreMessage: (msgId: string) => void;
  onSubmitIncomingChat: (payload: {
    user: string;
    text: string;
    language: SupportedLang;
    platform: ChatPlatform;
    role: ChatRole;
  }) => Promise<void>;
  onToggleDemoChat: () => void;
  onSendNextDemo: () => void;
  onToggleStageAspect: (next: StageAspect) => void;
  onReplayAnimateBuild: () => void;
  onChangePhotoBlend: (nextPct: number) => void;
  onFlipPhotoBlend: () => void;
  onToggleDetachMode: () => void;
  onToggleDetachSinglePart: (label: SceneLabel) => void;
  onSelectZonePreset: (preset: ProductZonePresetId) => void;
  onUpdateOverlayView: (patch: Partial<OverlayViewConfig>) => void;
  onResetOverlayView: () => void;
  onShowOverlay: () => void;
  onHideOverlay: () => void;
  onShowBuyLink: () => void;
  onClearPinnedChat: () => void;
  onSceneGraphExtracted: (graph: SceneGraph | null) => void;
  onTapSvgLabel: (label: SceneLabel) => void;
  onOpenHotkeys: () => void;
  onCameraStateChange: (active: boolean, label: string) => void;
  onCancelAutoSend: () => void;
  onUpdateDraft: (next: ChatDraftAnswer) => void;
  onShowComposerOnStream: () => void;
  onSpeakComposer: () => void;
  onSpeakCustomVoice: (text: string, lang: SupportedLang) => void;
  onSkipComposer: () => void;
  onScrapeTavily: () => void;
  onScrapeAndGenerateSvg: (query: string) => void;
  onToggleAudioTour: () => void;
  onStartSayItSeeIt: () => void;
  onStopSayItSeeIt: () => void;
  onToggleCameraAi: () => void;
  onAcceptSwitchProduct: (productId: string) => void;
  onDismissSwitchProduct: () => void;
  onPinProduct: (productId: string) => void;
  onQuickDrawProduct: (product: Product) => void;
  onReorderProducts: (fromIndex: number, toIndex: number) => void;
  onOpenAddProduct: () => void;
}

/**
 * Render the responsive Live broadcast screen.
 *
 * @param props - Live studio state and handlers.
 * @returns Live studio workspace container.
 */
export function LiveScreen(props: LiveScreenProps) {
  const [mobileTab, setMobileTab] = useState<MobileLiveTab>('cohost');

  const selectedMessage =
    props.chatMessages.find((m) => m.id === props.selectedMessageId) ?? null;

  return (
    <div
      data-testid="live-screen-workspace"
      className="flex flex-col gap-3 min-[1100px]:h-[calc(100vh-80px)] min-[1100px]:overflow-hidden"
    >
      {/* Main 3-Column Broadcast Grid on Desktop; Stage First + Tabs on Mobile */}
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 min-[1100px]:grid-cols-[276px_minmax(0,1fr)_332px] min-[1440px]:grid-cols-[320px_minmax(0,1fr)_360px]">
        {/* Stage Preview Hero — First on Mobile, Center on Desktop */}
        <div className="order-1 h-[470px] sm:h-[520px] min-[1100px]:order-2 min-[1100px]:h-auto min-[1100px]:min-h-0">
          <StagePreview
            product={props.activeProduct}
            svgMarkup={props.activeSvg}
            overlayVisible={props.overlayVisible}
            isBroadcastLive={props.isBroadcastLive}
            activeHighlight={props.activeHighlight}
            activeCard={props.activeCard}
            pinnedChat={props.pinnedChat}
            theme={props.theme}
            aspect={props.stageAspect}
            isSpeaking={props.isSpeaking}
            animateBuildKey={props.animateBuildKey}
            overlayView={props.overlayView}
            photoBlendPct={props.photoBlendPct}
            zonePreset={props.zonePreset}
            zonePresetSeq={props.zonePresetSeq}
            resetEaseActive={props.resetEaseActive}
            detachMode={props.detachMode}
            activePartnerTag={props.activePartnerTag}
            drawingElapsedSec={props.drawingElapsedById[props.activeProduct.id]}
            cameraResolution={props.cameraResolution}
            captureFrameRef={props.captureFrameRef}
            toggleCameraRef={props.toggleCameraRef}
            onChangeCameraResolution={props.onChangeCameraResolution}
            onToggleAspect={props.onToggleStageAspect}
            onReplayAnimateBuild={props.onReplayAnimateBuild}
            onChangePhotoBlend={props.onChangePhotoBlend}
            onFlipPhotoBlend={props.onFlipPhotoBlend}
            onToggleDetachMode={props.onToggleDetachMode}
            onSelectZonePreset={props.onSelectZonePreset}
            onUpdateOverlayView={props.onUpdateOverlayView}
            onResetOverlayView={props.onResetOverlayView}
            onShowOverlay={props.onShowOverlay}
            onHideOverlay={props.onHideOverlay}
            onShowBuyLink={props.onShowBuyLink}
            onClearPinnedChat={props.onClearPinnedChat}
            onSceneGraphExtracted={props.onSceneGraphExtracted}
            onTapSvgLabel={props.onTapSvgLabel}
            onCameraStateChange={props.onCameraStateChange}
          />
        </div>

        {/* Mobile Tab Switcher: Chat | Co-Host | Products (hidden on desktop >= 1100px) */}
        <div
          role="tablist"
          aria-label="Mobile studio panels"
          data-testid="mobile-live-tabs"
          className="order-2 grid grid-cols-3 gap-1.5 rounded-[12px] border border-[#E4E7EC] bg-white p-1 dark:border-[#232836] dark:bg-[#12151C] min-[1100px]:hidden"
        >
          {(
            [
              { id: 'chat', label: 'Chat' },
              { id: 'cohost', label: 'Co-Host' },
              { id: 'products', label: 'Products' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              data-testid={`mobile-live-tab-${t.id}`}
              aria-selected={mobileTab === t.id}
              onClick={() => setMobileTab(t.id)}
              className={`h-11 rounded-[9px] text-[13px] font-semibold cursor-pointer ${
                mobileTab === t.id
                  ? 'bg-[#14B8A6] text-[#0B0D12]'
                  : 'text-[#5B6474] dark:text-[#8A91A3]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* Column 1: Live Chat (visible on desktop or when mobileTab === 'chat') */}
        <div
          className={`order-3 min-h-[420px] min-[1100px]:order-1 min-[1100px]:block min-[1100px]:min-h-0 ${
            mobileTab === 'chat' ? 'block' : 'hidden'
          }`}
        >
          <LiveChatColumn
            messages={props.chatMessages}
            selectedMessageId={props.selectedMessageId}
            matchedChatId={props.matchedChatId}
            isDemoRunning={props.isDemoRunning}
            isEvaluating={props.isEvaluatingChat}
            activeLang={props.activeLang}
            sourceMode={props.chatSourceMode}
            onChangeSourceMode={props.onChangeChatSourceMode}
            onYouTubeViewersUpdate={props.onYouTubeViewersUpdate}
            onSelectMessage={props.onSelectMessage}
            onQuickAnswer={props.onQuickAnswerMessage}
            onPinChatToStream={props.onPinChatToStream}
            onIgnoreMessage={props.onIgnoreMessage}
            onSubmitIncoming={props.onSubmitIncomingChat}
            onToggleDemo={props.onToggleDemoChat}
            onSendNextDemo={props.onSendNextDemo}
          />
        </div>

        {/* Column 3: Co-Host 4-Tab Panel (visible on desktop or when mobileTab === 'cohost') */}
        <div
          className={`order-3 min-h-[420px] min-[1100px]:order-3 min-[1100px]:block min-[1100px]:min-h-0 ${
            mobileTab === 'cohost' ? 'block' : 'hidden'
          }`}
        >
          <CoHostColumn
            activeProduct={props.activeProduct}
            products={props.products}
            partLabels={props.partLabels}
            partQuestionCounts={props.partQuestionCounts}
            detachedParts={props.overlayView.parts ?? {}}
            activeHighlight={props.activeHighlight}
            activeLang={props.activeLang}
            selectedMessage={selectedMessage}
            draft={props.draft}
            autoSendSecondsLeft={props.autoSendSecondsLeft}
            isScrapingTavily={props.isScrapingTavily}
            isGeneratingSvgFromScrape={props.isGeneratingSvgFromScrape}
            scrapeStageLabel={props.scrapeStageLabel}
            webRedrawStep={props.webRedrawStep}
            webRedrawElapsedSec={props.webRedrawElapsedSec}
            webRedrawSources={props.webRedrawSources}
            isSpeaking={props.isSpeaking}
            isTourRunning={props.isTourRunning}
            isSayItListening={props.isSayItListening}
            sayItTranscript={props.sayItTranscript}
            sayItSupported={props.sayItSupported}
            cameraAiOn={props.cameraAiOn}
            cameraReconnecting={props.cameraReconnecting}
            latestThumbUrl={props.latestThumbUrl}
            cameraReading={props.cameraReading}
            suggestedSwitchProduct={props.suggestedSwitchProduct}
            autoPinSecondsLeft={props.autoPinSecondsLeft}
            onChangeLang={props.onChangeLang}
            onCancelAutoSend={props.onCancelAutoSend}
            onUpdateDraft={props.onUpdateDraft}
            onShowComposerOnStream={props.onShowComposerOnStream}
            onSpeakComposer={props.onSpeakComposer}
            onSpeakCustomVoice={props.onSpeakCustomVoice}
            onSkipComposer={props.onSkipComposer}
            onHighlightPartChip={props.onTapSvgLabel}
            onToggleDetachSinglePart={props.onToggleDetachSinglePart}
            onScrapeTavily={props.onScrapeTavily}
            onScrapeAndGenerateSvg={props.onScrapeAndGenerateSvg}
            onToggleAudioTour={props.onToggleAudioTour}
            onStartSayItSeeIt={props.onStartSayItSeeIt}
            onStopSayItSeeIt={props.onStopSayItSeeIt}
            onToggleCameraAi={props.onToggleCameraAi}
            onAcceptSwitchProduct={props.onAcceptSwitchProduct}
            onDismissSwitchProduct={props.onDismissSwitchProduct}
          />
        </div>

        {/* Mobile Products Quick List (when mobileTab === 'products') */}
        <div className={`order-3 min-[1100px]:hidden ${mobileTab === 'products' ? 'block' : 'hidden'}`}>
          <div className="cohost-panel space-y-2 p-3">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-[14px] font-bold text-[#0F1218] dark:text-[#E8EAF0]">
                Products ({props.products.length})
              </h2>
              <button
                type="button"
                onClick={props.onOpenAddProduct}
                className="inline-flex h-11 items-center rounded-[10px] bg-[#14B8A6] px-3 text-[12px] font-semibold text-[#0B0D12]"
              >
                + Add product
              </button>
            </div>
            <div className="space-y-2">
              {props.products.map((prod) => {
                const pinned = prod.id === props.activeProduct.id;
                return (
                  <div
                    key={prod.id}
                    className={`flex items-center justify-between gap-2 rounded-[10px] border p-2.5 ${
                      pinned
                        ? 'border-[#14B8A6] bg-[#14B8A6]/10'
                        : 'border-[#E4E7EC] bg-[#F6F7F9] dark:border-[#232836] dark:bg-[#181C25]'
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="truncate text-[13px] font-semibold text-[#0F1218] dark:text-[#E8EAF0]">
                        {prod.name}
                      </p>
                      <p className="font-mono-tabular text-[11px] text-[#F5B544]">{prod.price}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => props.onPinProduct(prod.id)}
                      className={`h-11 shrink-0 rounded-[9px] px-3.5 text-[12px] font-semibold ${
                        pinned
                          ? 'bg-[#14B8A6] text-[#0B0D12]'
                          : 'border border-[#E4E7EC] bg-white text-[#0F1218] dark:border-[#232836] dark:bg-[#12151C] dark:text-[#E8EAF0]'
                      }`}
                    >
                      {pinned ? 'Pinned' : 'Pin'}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* Swipeable Show Tray */}
      <ShowTray
        products={props.products}
        activeProductId={props.activeProduct.id}
        activeLang={props.activeLang}
        questionCountsByProduct={props.questionCountsByProduct}
        drawingElapsedById={props.drawingElapsedById}
        onPinProduct={props.onPinProduct}
        onQuickDrawProduct={props.onQuickDrawProduct}
        onReorderProducts={props.onReorderProducts}
        onOpenAddProduct={props.onOpenAddProduct}
        onOpenHotkeys={props.onOpenHotkeys}
      />
    </div>
  );
}
