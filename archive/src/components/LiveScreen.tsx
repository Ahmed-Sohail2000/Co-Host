/**
 * LIVE Broadcast Control Screen for Co-Host
 *
 * Feature Overview:
 * The main operational screen used by a seller during an OBS live stream.
 * Designed for fast, unmistakable host actions under broadcast pressure:
 * - Product Switcher strip to switch items on the fly.
 * - Prominent "Show overlay" and "Hide overlay" buttons plus Overlay Language
 *   selector (`en, de, tr, ar, fr, es`).
 * - "Audio description" start/stop button for accessible 30-second guided tours.
 * - "Auto co-host" toggle for optional OBS Virtual Camera recognition.
 * - Two-column workspace pairing the sanitized F13 drawing preview + clickable
 *   part chips with the live Viewer Chat console + newest-first Activity Log.
 *
 * Use Cases:
 * - Running an entire live shopping segment from a single screen.
 * - Clicking a part chip to light up that part in OBS within milliseconds.
 * - Running Demo Chat or Audio Description during live demos.
 */

import { Camera, Eye, EyeOff, Square, Volume2 } from 'lucide-react';
import { APP_CONFIG } from '../config/appConfig';
import type {
  ActivityEntry,
  OverlayCardPayload,
  Product,
  SceneGraph,
  SceneLabel,
  SupportedLang,
} from '../types/cohost';
import { AutoCohostPanel } from './AutoCohostPanel';
import { ChatConsole } from './ChatConsole';
import { OverlayPreview } from './OverlayPreview';

interface LiveScreenProps {
  products: Product[];
  activeProduct: Product;
  activeLang: SupportedLang;
  activeSvg: string;
  overlayVisible: boolean;
  activeHighlight: string | null;
  activeCard: OverlayCardPayload | null;
  askedBy: string | null;
  isChatBusy: boolean;
  isDemoRunning: boolean;
  demoStepIndex: number;
  isTourRunning: boolean;
  autoCohostEnabled: boolean;
  activityLog: ActivityEntry[];
  onSelectProduct: (productId: string) => void;
  onSelectLang: (lang: SupportedLang) => void;
  onShowOverlay: () => void;
  onHideOverlay: () => void;
  onSceneReady: (scene: SceneGraph) => void;
  onHighlightPart: (label: SceneLabel | null) => void;
  onSendMessage: (viewer: string, message: string, language: SupportedLang) => Promise<void>;
  onToggleDemoChat: () => void;
  onToggleAudioDescription: () => void;
  onToggleAutoCohost: () => void;
  onRecognizedProductSwitch: (product: Product, confidence: number) => void;
  onClearLog: () => void;
  onGoToProducts: () => void;
}

/**
 * Render the LIVE host panel screen.
 *
 * @param props - Live broadcast state and action handlers.
 * @returns Main live control layout.
 */
export function LiveScreen({
  products,
  activeProduct,
  activeLang,
  activeSvg,
  overlayVisible,
  activeHighlight,
  activeCard,
  askedBy,
  isChatBusy,
  isDemoRunning,
  demoStepIndex,
  isTourRunning,
  autoCohostEnabled,
  activityLog,
  onSelectProduct,
  onSelectLang,
  onShowOverlay,
  onHideOverlay,
  onSceneReady,
  onHighlightPart,
  onSendMessage,
  onToggleDemoChat,
  onToggleAudioDescription,
  onToggleAutoCohost,
  onRecognizedProductSwitch,
  onClearLog,
  onGoToProducts,
}: LiveScreenProps) {
  return (
    <div className="space-y-5">
      {/* Broadcast Control Strip */}
      <section
        aria-label="Broadcast controls"
        className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"
      >
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          {/* Product switcher */}
          <div className="flex flex-wrap items-center gap-2">
            <span className="mr-1 text-xs font-semibold text-slate-500 dark:text-slate-400">
              Product
            </span>
            {products.map((p) => {
              const isSelected = p.id === activeProduct.id;
              const langsCount = Object.keys(p.svgs).length;
              return (
                <button
                  key={p.id}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => onSelectProduct(p.id)}
                  className={`inline-flex min-h-[42px] items-center gap-2 rounded-lg border px-3.5 py-2 text-sm font-medium whitespace-nowrap transition-colors cursor-pointer ${
                    isSelected
                      ? 'border-slate-950 bg-slate-950 text-white dark:border-white dark:bg-white dark:text-slate-950'
                      : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800'
                  }`}
                >
                  <span>{p.name}</span>
                  <span className="font-mono-tabular text-xs opacity-80">{p.price}</span>
                  {langsCount === 0 && (
                    <span className="text-[11px] opacity-65">· no SVG</span>
                  )}
                </button>
              );
            })}
          </div>

          {/* Primary broadcast actions */}
          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor="live-overlay-lang" className="sr-only">
              Overlay language
            </label>
            <select
              id="live-overlay-lang"
              value={activeLang}
              onChange={(e) => onSelectLang(e.target.value as SupportedLang)}
              className="min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            >
              {APP_CONFIG.languages.map((l) => (
                <option key={l.code} value={l.code}>
                  {l.code.toUpperCase()}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={onShowOverlay}
              aria-pressed={overlayVisible}
              className={`inline-flex min-h-[42px] items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                overlayVisible
                  ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                  : 'bg-blue-600 text-white hover:bg-blue-700'
              }`}
            >
              <Eye className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{overlayVisible ? 'Overlay Live' : 'Show overlay'}</span>
            </button>

            <button
              type="button"
              onClick={onHideOverlay}
              disabled={!overlayVisible}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-800 whitespace-nowrap transition-colors hover:bg-slate-50 disabled:opacity-45 cursor-pointer dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <EyeOff className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Hide</span>
            </button>

            <button
              type="button"
              onClick={onToggleAudioDescription}
              className={`inline-flex min-h-[42px] items-center gap-2 rounded-lg border px-4 py-2 text-sm font-medium whitespace-nowrap transition-colors cursor-pointer ${
                isTourRunning
                  ? 'border-red-600 bg-red-600 text-white hover:bg-red-700'
                  : 'border-slate-300 bg-white text-slate-900 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              {isTourRunning ? (
                <>
                  <Square className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Stop tour</span>
                </>
              ) : (
                <>
                  <Volume2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Audio description</span>
                </>
              )}
            </button>

            <button
              type="button"
              role="switch"
              aria-checked={autoCohostEnabled}
              onClick={onToggleAutoCohost}
              className={`inline-flex min-h-[42px] items-center gap-2 rounded-lg border px-4 py-2 text-sm font-medium whitespace-nowrap transition-colors cursor-pointer ${
                autoCohostEnabled
                  ? 'border-blue-600 bg-blue-50 text-blue-700 dark:border-blue-500 dark:bg-blue-950/60 dark:text-blue-300'
                  : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800'
              }`}
            >
              <Camera className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Auto co-host</span>
            </button>
          </div>
        </div>
      </section>

      {/* Optional Auto Co-Host Camera Drawer */}
      <AutoCohostPanel
        enabled={autoCohostEnabled}
        products={products}
        activeProductId={activeProduct.id}
        onRecognizedProductSwitch={onRecognizedProductSwitch}
      />

      {/* Main Two-Column Broadcast Workspace */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className="lg:col-span-7">
          <OverlayPreview
            product={activeProduct}
            svgMarkup={activeSvg}
            overlayVisible={overlayVisible}
            activeHighlight={activeHighlight}
            activeCard={activeCard}
            askedBy={askedBy}
            onSceneReady={onSceneReady}
            onHighlightPart={onHighlightPart}
            onGoToProducts={onGoToProducts}
          />
        </div>
        <div className="lg:col-span-5">
          <ChatConsole
            isBusy={isChatBusy}
            isDemoRunning={isDemoRunning}
            demoStepIndex={demoStepIndex}
            activityLog={activityLog}
            onSendMessage={onSendMessage}
            onToggleDemoChat={onToggleDemoChat}
            onClearLog={onClearLog}
          />
        </div>
      </div>
    </div>
  );
}
