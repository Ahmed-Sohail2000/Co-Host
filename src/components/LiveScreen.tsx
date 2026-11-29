/**
 * Live Broadcast Studio Screen for Co-Host Studio (`src/components/LiveScreen.tsx`)
 *
 * Feature Overview:
 * Composes the non-scrolling 1080p studio layout (gracefully adaptive at 1280×800
 * and stacked cleanly on mobile < 1100 px):
 * - Top full-height 3-column workspace (`flex-1 min-h-0`):
 *   - Left: `LiveChatColumn` (`280 px` at 1280 px, `320 px` at >= 1440 px)
 *   - Center: `StagePreview` (`minmax(0, 1fr)`)
 *   - Right: `CoHostColumn` (`330 px` at 1280 px, `360 px` at >= 1440 px)
 * - Bottom: Docked `112 px` `ShowTray` always fully visible within `100vh - 56px`.
 *
 * Live Show Use Cases:
 * - Operating chat triage, F13 Photo Reveal stage controls, 4-tab Co-Host panel,
 *   and the Show Tray simultaneously with zero page scrolling on 1080p monitors.
 *
 * Inputs / Outputs:
 * - Receives live studio state and callbacks from `App.tsx` and routes them cleanly
 *   to `LiveChatColumn`, `StagePreview`, `CoHostColumn`, and `ShowTray`.
 *
 * Partners Used:
 * - Coordinates F13 Espresso, Gemini, Gradium, Tavily, ClickHouse, and Aikido.
 */

import type { MutableRefObject } from 'react';
import type { ProductZonePresetId } from '../config';
import type {
  CameraWatchResult,
  ChatDraftAnswer,
  ChatPlatform,
  ChatRole,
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
import { CoHostColumn } from './CoHostColumn';
import { LiveChatColumn } from './LiveChatColumn';
import { ShowTray } from './ShowTray';
import { StagePreview } from './StagePreview';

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
  theme: 'light' | 'dark';
  stageAspect: StageAspect;
  animateBuildKey: number;
  overlayView: OverlayViewConfig;
  photoBlendPct: number;
  zonePreset: ProductZonePresetId;
  activePartnerTag: string | null;
  drawingElapsedById: Record<string, number>;
  // Chat props
  chatMessages: LiveChatMessage[];
  selectedMessageId: string | null;
  matchedChatId: string | null;
  isDemoRunning: boolean;
  isEvaluatingChat: boolean;
  // Co-Host props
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
  // Camera AI props
  cameraAiOn: boolean;
  cameraReconnecting: boolean;
  latestThumbUrl: string | null;
  cameraReading: CameraWatchResult | null;
  suggestedSwitchProduct: Product | null;
  autoPinSecondsLeft: number | null;
  captureFrameRef: MutableRefObject<(() => string | null) | null>;
  // Show Tray stats
  questionCountsByProduct: Record<string, number>;
  // Handlers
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
  onSelectZonePreset: (preset: ProductZonePresetId) => void;
  onUpdateOverlayView: (patch: Partial<OverlayViewConfig>) => void;
  onResetOverlayView: () => void;
  onShowOverlay: () => void;
  onHideOverlay: () => void;
  onShowBuyLink: () => void;
  onClearPinnedChat: () => void;
  onSceneGraphExtracted: (graph: SceneGraph | null) => void;
  onTapSvgLabel: (label: SceneLabel) => void;
  onCopyObsUrl: () => void;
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
 * Render the Live broadcast screen with a locked non-scrolling 1080p viewport
 * and docked 112 px Show Tray.
 *
 * @param props - Live studio state and handlers.
 * @returns Live studio workspace container.
 */
export function LiveScreen(props: LiveScreenProps) {
  const selectedMessage =
    props.chatMessages.find((m) => m.id === props.selectedMessageId) ?? null;

  return (
    <div
      data-testid="live-screen-workspace"
      className="flex flex-col gap-3 min-[1100px]:h-[calc(100vh-80px)] min-[1100px]:overflow-hidden"
    >
      {/* Main 3-Column Broadcast Grid on Desktop; Stage -> Co-Host -> Chat on Mobile */}
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 min-[1100px]:grid-cols-[276px_minmax(0,1fr)_332px] min-[1440px]:grid-cols-[320px_minmax(0,1fr)_360px]">
        {/* Column 1: Live Chat */}
        <div className="order-3 min-h-[440px] min-[1100px]:order-1 min-[1100px]:min-h-0">
          <LiveChatColumn
            messages={props.chatMessages}
            selectedMessageId={props.selectedMessageId}
            matchedChatId={props.matchedChatId}
            isDemoRunning={props.isDemoRunning}
            isEvaluating={props.isEvaluatingChat}
            activeLang={props.activeLang}
            onSelectMessage={props.onSelectMessage}
            onQuickAnswer={props.onQuickAnswerMessage}
            onPinChatToStream={props.onPinChatToStream}
            onIgnoreMessage={props.onIgnoreMessage}
            onSubmitIncoming={props.onSubmitIncomingChat}
            onToggleDemo={props.onToggleDemoChat}
            onSendNextDemo={props.onSendNextDemo}
          />
        </div>

        {/* Column 2: Stage Preview Hero */}
        <div className="order-1 min-h-[520px] min-[1100px]:order-2 min-[1100px]:min-h-0">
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
            activePartnerTag={props.activePartnerTag}
            drawingElapsedSec={props.drawingElapsedById[props.activeProduct.id]}
            captureFrameRef={props.captureFrameRef}
            onToggleAspect={props.onToggleStageAspect}
            onReplayAnimateBuild={props.onReplayAnimateBuild}
            onChangePhotoBlend={props.onChangePhotoBlend}
            onFlipPhotoBlend={props.onFlipPhotoBlend}
            onSelectZonePreset={props.onSelectZonePreset}
            onUpdateOverlayView={props.onUpdateOverlayView}
            onResetOverlayView={props.onResetOverlayView}
            onShowOverlay={props.onShowOverlay}
            onHideOverlay={props.onHideOverlay}
            onShowBuyLink={props.onShowBuyLink}
            onClearPinnedChat={props.onClearPinnedChat}
            onSceneGraphExtracted={props.onSceneGraphExtracted}
            onTapSvgLabel={props.onTapSvgLabel}
            onCopyObsUrl={props.onCopyObsUrl}
            onCameraStateChange={props.onCameraStateChange}
          />
        </div>

        {/* Column 3: Co-Host 4-Tab Panel */}
        <div className="order-2 min-h-[420px] min-[1100px]:order-3 min-[1100px]:min-h-0">
          <CoHostColumn
            activeProduct={props.activeProduct}
            products={props.products}
            partLabels={props.partLabels}
            activeHighlight={props.activeHighlight}
            activeLang={props.activeLang}
            selectedMessage={selectedMessage}
            draft={props.draft}
            autoSendSecondsLeft={props.autoSendSecondsLeft}
            isScrapingTavily={props.isScrapingTavily}
            isGeneratingSvgFromScrape={props.isGeneratingSvgFromScrape}
            scrapeStageLabel={props.scrapeStageLabel}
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
      </div>

      {/* Docked 112px Show Tray */}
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
