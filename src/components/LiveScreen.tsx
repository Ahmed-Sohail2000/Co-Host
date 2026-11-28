/**
 * Live Broadcast Studio Screen for Co-Host
 *
 * Feature Overview:
 * Implements the 3-column desktop broadcast workspace + bottom Show Tray
 * modeled after vertical live-shopping studios:
 * - Desktop (>= 1100px):
 *   `[ Chat (320px) ] | [ Stage Preview 9:16 or 16:9 (1fr) ] | [ Co-Host (360px) ]`
 *   anchored above the horizontal drag-to-reorder `ShowTray`.
 * - Mobile / Tablet (< 1100px):
 *   Stacks cleanly as `Stage Preview -> Co-Host -> Chat`, with `ShowTray`
 *   available as a tactile slide-up bottom sheet.
 *
 * Use Cases:
 * - Running an entire live-shopping stream from a single zero-clutter console.
 */

import type { MutableRefObject } from 'react';
import type {
  AutoCohostLevel,
  CameraWatchResult,
  ChatDraftAnswer,
  ChatPlatform,
  ChatRole,
  LiveChatMessage,
  OverlayCardPayload,
  OverlayPinnedChat,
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
  activeHighlight: string | null;
  activeCard: OverlayCardPayload | null;
  pinnedChat: OverlayPinnedChat | null;
  partLabels: SceneLabel[];
  stageAspect: StageAspect;
  serverBaseUrl: string;
  localServerReachable: boolean;
  obsConnected: boolean;
  movePartsMode: boolean;
  animateBuildKey: number;
  // Chat props
  chatMessages: LiveChatMessage[];
  selectedMessageId: string | null;
  isDemoRunning: boolean;
  isEvaluatingChat: boolean;
  // Co-Host Composer & Auto props
  autoLevel: AutoCohostLevel;
  draft: ChatDraftAnswer | null;
  autoSendSecondsLeft: number | null;
  isScrapingTavily: boolean;
  isSpeaking: boolean;
  isTourRunning: boolean;
  // Camera Co-Host props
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
  onToggleMoveParts: () => void;
  onReplayAnimateBuild: () => void;
  onShowOverlay: () => void;
  onHideOverlay: () => void;
  onShowBuyLink: () => void;
  onClearPinnedChat: () => void;
  onSceneGraphExtracted: (graph: SceneGraph | null) => void;
  onTapSvgLabel: (label: SceneLabel) => void;
  onOpenSetup: () => void;
  onOpenHotkeys: () => void;
  onCameraStateChange: (active: boolean, label: string) => void;
  onChangeAutoLevel: (level: AutoCohostLevel) => void;
  onCancelAutoSend: () => void;
  onUpdateDraft: (next: ChatDraftAnswer) => void;
  onShowComposerOnStream: () => void;
  onSpeakComposer: () => void;
  onSkipComposer: () => void;
  onScrapeTavily: () => void;
  onToggleAudioTour: () => void;
  onToggleCameraAi: () => void;
  onAcceptSwitchProduct: (productId: string) => void;
  onDismissSwitchProduct: () => void;
  onPinProduct: (productId: string) => void;
  onReorderProducts: (fromIndex: number, toIndex: number) => void;
  onOpenAddProduct: () => void;
}

/**
 * Render the Live broadcast screen with responsive 3-column layout and Show Tray.
 *
 * @param props - Live state, camera refs, chat queue, composer state, and action callbacks.
 * @returns Live screen layout.
 */
export function LiveScreen(props: LiveScreenProps) {
  const selectedMessage =
    props.chatMessages.find((m) => m.id === props.selectedMessageId) ?? null;

  return (
    <div className="flex flex-col gap-3 min-[1100px]:h-[calc(100vh-24px)] min-[1100px]:min-h-[700px]">
      {/* Main 3-Column Broadcast Grid on Desktop; Stage -> Co-Host -> Chat on Mobile */}
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 min-[1100px]:grid-cols-[320px_minmax(0,1fr)_360px]">
        {/* Column 1 on Desktop (Order 3 on Mobile): Live Chat */}
        <div className="order-3 min-h-[460px] min-[1100px]:order-1 min-[1100px]:min-h-0">
          <LiveChatColumn
            messages={props.chatMessages}
            selectedMessageId={props.selectedMessageId}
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

        {/* Column 2 on Desktop (Order 1 on Mobile): Stage Preview Hero */}
        <div className="order-1 min-h-0 min-[1100px]:order-2">
          <StagePreview
            product={props.activeProduct}
            svgMarkup={props.activeSvg}
            overlayVisible={props.overlayVisible}
            activeHighlight={props.activeHighlight}
            activeCard={props.activeCard}
            pinnedChat={props.pinnedChat}
            recentChat={props.chatMessages}
            aspect={props.stageAspect}
            serverBaseUrl={props.serverBaseUrl}
            localServerReachable={props.localServerReachable}
            obsConnected={props.obsConnected}
            isSpeaking={props.isSpeaking}
            movePartsMode={props.movePartsMode}
            animateBuildKey={props.animateBuildKey}
            captureFrameRef={props.captureFrameRef}
            onToggleAspect={props.onToggleStageAspect}
            onToggleMoveParts={props.onToggleMoveParts}
            onReplayAnimateBuild={props.onReplayAnimateBuild}
            onShowOverlay={props.onShowOverlay}
            onHideOverlay={props.onHideOverlay}
            onShowBuyLink={props.onShowBuyLink}
            onClearPinnedChat={props.onClearPinnedChat}
            onSceneGraphExtracted={props.onSceneGraphExtracted}
            onTapSvgLabel={props.onTapSvgLabel}
            onOpenSetup={props.onOpenSetup}
            onCameraStateChange={props.onCameraStateChange}
          />
        </div>

        {/* Column 3 on Desktop (Order 2 on Mobile): Co-Host Panel */}
        <div className="order-2 min-h-0 min-[1100px]:order-3">
          <CoHostColumn
            activeProduct={props.activeProduct}
            products={props.products}
            partLabels={props.partLabels}
            activeHighlight={props.activeHighlight}
            autoLevel={props.autoLevel}
            selectedMessage={selectedMessage}
            draft={props.draft}
            autoSendSecondsLeft={props.autoSendSecondsLeft}
            isScrapingTavily={props.isScrapingTavily}
            isSpeaking={props.isSpeaking}
            isTourRunning={props.isTourRunning}
            cameraAiOn={props.cameraAiOn}
            cameraReconnecting={props.cameraReconnecting}
            latestThumbUrl={props.latestThumbUrl}
            cameraReading={props.cameraReading}
            suggestedSwitchProduct={props.suggestedSwitchProduct}
            autoPinSecondsLeft={props.autoPinSecondsLeft}
            onChangeAutoLevel={props.onChangeAutoLevel}
            onCancelAutoSend={props.onCancelAutoSend}
            onUpdateDraft={props.onUpdateDraft}
            onShowComposerOnStream={props.onShowComposerOnStream}
            onSpeakComposer={props.onSpeakComposer}
            onSkipComposer={props.onSkipComposer}
            onHighlightPartChip={props.onTapSvgLabel}
            onScrapeTavily={props.onScrapeTavily}
            onToggleAudioTour={props.onToggleAudioTour}
            onToggleCameraAi={props.onToggleCameraAi}
            onAcceptSwitchProduct={props.onAcceptSwitchProduct}
            onDismissSwitchProduct={props.onDismissSwitchProduct}
          />
        </div>
      </div>

      {/* Bottom Show Tray (Horizontal Strip on Desktop, Slide-Up Sheet on Mobile) */}
      <ShowTray
        products={props.products}
        activeProductId={props.activeProduct.id}
        activeLang={props.activeLang}
        questionCountsByProduct={props.questionCountsByProduct}
        onPinProduct={props.onPinProduct}
        onReorderProducts={props.onReorderProducts}
        onOpenAddProduct={props.onOpenAddProduct}
        onOpenHotkeys={props.onOpenHotkeys}
      />
    </div>
  );
}
