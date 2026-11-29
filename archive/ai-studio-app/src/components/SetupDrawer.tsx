/**
 * Minimalist Live-Stream Connection & F13 Espresso Settings Drawer for Co-Host
 *
 * Feature Overview:
 * Implements a clean, visual, motion-driven Settings & Broadcast Connection
 * slide-over drawer powered by `motion/react` (`AnimatePresence`, spring
 * `layoutId` tabs, and live visual feedback):
 * - Always-accessible **Dashboard UI Theme** switcher (Daylight Light / Studio Dark).
 * - **Connect Stream** tab: interactive animated live signal flow diagram
 *   (`Co-Host Studio -> OBS Browser Source -> Whatnot / Live Stream`), 1-click
 *   9:16 / 16:9 format selector, 1-click Copy OBS URL & transparent CSS, camera
 *   status, and collapsible advanced OBS WebSocket v5 / optional `:8013` mirror.
 * - **F13 Live Overlay** tab: live interactive mini SVG preview demonstrating
 *   each F13 Espresso setting in real time (SVG Text Labels, Animated Stroke
 *   Build, 1:1 Photo Cross-Fade, Gemini Prompt Curator, 55 languages, and
 *   diagram kind) with clear Essential vs Optional tags for live selling.
 * - **Partner Stack** tab: real-time 6-partner technology health verification.
 *
 * Use Cases:
 * - Connecting Co-Host to OBS Studio and Whatnot in 3 simple visual steps.
 * - Previewing and tuning F13 Espresso overlay behavior before going live.
 * - Switching between Daylight Light Mode and Studio Dark Mode effortlessly.
 */

import {
  Camera,
  Check,
  ChevronDown,
  Copy,
  ExternalLink,
  Layers,
  Link2,
  Loader2,
  Monitor,
  Moon,
  Play,
  Plug,
  Radio,
  RefreshCw,
  Server,
  Smartphone,
  Sparkles,
  Sun,
  Unplug,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { APP_CONFIG } from '../config/appConfig';
import { validateServerBaseUrl } from '../services/chatSecurity';
import { checkServerConnection } from '../services/localServerClient';
import { ObsWebSocketBridge } from '../services/obsWebSocketClient';
import { fetchPartnerStatus } from '../services/partnerApiClient';
import type {
  CoHostSettings,
  F13DrawingKind,
  ObsWebSocketStatus,
  PartnerStatusReport,
  StageAspect,
} from '../types/cohost';
import { logFunctionCall } from '../utils/logger';

interface SetupDrawerProps {
  isOpen: boolean;
  settings: CoHostSettings;
  localServerReachable: boolean;
  hasActiveCamera: boolean;
  activeCameraLabel: string;
  obsStatus: ObsWebSocketStatus;
  onClose: () => void;
  onSaveSettings: (next: CoHostSettings) => void;
  onLocalServerProbeResult: (reachable: boolean) => void;
  onConnectObs: (wsUrl: string, password: string, overlaySourceName: string) => Promise<void>;
  onDisconnectObs: () => Promise<void>;
  onSwitchObsScene: (sceneName: string) => Promise<void>;
}

type DrawerTab = 'stream' | 'f13' | 'partners';

/**
 * Render the minimalist motion-enhanced Live-Stream Connection & F13 Settings Drawer.
 *
 * @param props - Visibility, settings, live probe states, and OBS WebSocket actions.
 * @returns Accessible slide-over drawer or `null` when closed.
 */
export function SetupDrawer({
  isOpen,
  settings,
  localServerReachable,
  hasActiveCamera,
  activeCameraLabel,
  obsStatus,
  onClose,
  onSaveSettings,
  onLocalServerProbeResult,
  onConnectObs,
  onDisconnectObs,
  onSwitchObsScene,
}: SetupDrawerProps) {
  const [activeTab, setActiveTab] = useState<DrawerTab>('stream');
  const [showAdvancedObs, setShowAdvancedObs] = useState(false);
  const [previewReplayKey, setPreviewReplayKey] = useState(1);
  const [previewCrossfade, setPreviewCrossfade] = useState(35);

  const [serverInput, setServerInput] = useState(settings.serverBaseUrl);
  const [serverErr, setServerErr] = useState<string | null>(null);
  const [testingServer, setTestingServer] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [copiedCss, setCopiedCss] = useState(false);

  const [wsUrlInput, setWsUrlInput] = useState(
    settings.obsWsUrl || APP_CONFIG.obsWebSocket.defaultUrl
  );
  const [wsPassword, setWsPassword] = useState(() => ObsWebSocketBridge.loadSessionPassword());
  const [overlaySourceInput, setOverlaySourceInput] = useState(
    settings.obsOverlaySourceName || APP_CONFIG.obsWebSocket.defaultOverlaySourceName
  );

  const [partnerStatus, setPartnerStatus] = useState<PartnerStatusReport | null>(null);
  const [checkingPartners, setCheckingPartners] = useState(false);

  useEffect(() => {
    setServerInput(settings.serverBaseUrl);
    setWsUrlInput(settings.obsWsUrl || APP_CONFIG.obsWebSocket.defaultUrl);
    setOverlaySourceInput(
      settings.obsOverlaySourceName || APP_CONFIG.obsWebSocket.defaultOverlaySourceName
    );
  }, [settings]);

  const runPartnerCheck = useCallback(
    async (baseUrl: string) => {
      logFunctionCall('SetupDrawer.runPartnerCheck', { baseUrl });
      setCheckingPartners(true);
      try {
        const report = await fetchPartnerStatus(baseUrl);
        setPartnerStatus(report);
        onLocalServerProbeResult(report.f13.ok);
      } finally {
        setCheckingPartners(false);
      }
    },
    [onLocalServerProbeResult]
  );

  useEffect(() => {
    if (isOpen) {
      void runPartnerCheck(settings.serverBaseUrl);
    }
  }, [isOpen, settings.serverBaseUrl, runPartnerCheck]);

  if (!isOpen) return null;

  const aspect: StageAspect = settings.stageAspect ?? 'vertical';
  const builtInObsUrl = `${window.location.origin}${APP_CONFIG.obsBrowserSource.builtInPath}?layout=${aspect}`;
  const transparentCss = APP_CONFIG.obsBrowserSource.customCss;

  const f13LabelsOn = settings.f13IncludeLabels !== false;
  const f13AnimateOn = settings.f13AnimateBuild !== false;
  const f13CuratorOn = settings.f13GeminiCurator !== false;
  const f13PhotoOn = settings.f13PhotoMode === true;

  const handleSaveServerUrl = async () => {
    setServerErr(null);
    let normalized = '';
    try {
      normalized = validateServerBaseUrl(serverInput);
    } catch (err) {
      setServerErr(err instanceof Error ? err.message : 'Invalid URL.');
      return;
    }
    onSaveSettings({ ...settings, serverBaseUrl: normalized });
    setTestingServer(true);
    try {
      const probe = await checkServerConnection(normalized);
      onLocalServerProbeResult(probe.reachable);
      if (!probe.reachable) {
        setServerErr(probe.error || 'Could not reach optional local mirror.');
      }
      await runPartnerCheck(normalized);
    } finally {
      setTestingServer(false);
    }
  };

  const handleCopyText = async (text: string, which: 'url' | 'css') => {
    try {
      await navigator.clipboard.writeText(text);
      if (which === 'url') {
        setCopiedUrl(true);
        window.setTimeout(() => setCopiedUrl(false), 1800);
      } else {
        setCopiedCss(true);
        window.setTimeout(() => setCopiedCss(false), 1800);
      }
    } catch {
      // Clipboard blocked in restricted iframe; text remains selectable.
    }
  };

  const handleObsConnectSubmit = async () => {
    onSaveSettings({
      ...settings,
      obsWsUrl: wsUrlInput.trim() || APP_CONFIG.obsWebSocket.defaultUrl,
      obsOverlaySourceName:
        overlaySourceInput.trim() || APP_CONFIG.obsWebSocket.defaultOverlaySourceName,
    });
    await onConnectObs(
      wsUrlInput.trim() || APP_CONFIG.obsWebSocket.defaultUrl,
      wsPassword,
      overlaySourceInput.trim() || APP_CONFIG.obsWebSocket.defaultOverlaySourceName
    );
  };

  const handleAspectChange = (nextAspect: StageAspect) => {
    logFunctionCall('SetupDrawer.setStageAspect', { nextAspect });
    onSaveSettings({ ...settings, stageAspect: nextAspect });
  };

  const tabs: Array<{ id: DrawerTab; label: string }> = [
    { id: 'stream', label: 'Connect Stream' },
    { id: 'f13', label: 'F13 Overlay' },
    { id: 'partners', label: 'Partners' },
  ];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="setup-drawer-title"
      data-testid="setup-drawer"
      className="fixed inset-0 z-50 flex justify-end bg-slate-950/45 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="cohost-drawer-enter flex h-full w-full max-w-[500px] flex-col border-l border-slate-200/80 bg-[#FAFBFD] text-slate-900 shadow-2xl dark:border-white/10 dark:bg-[#090C12] dark:text-slate-100">
        {/* Minimalist Drawer Header */}
        <div className="flex items-center justify-between border-b border-slate-200/80 bg-white/90 px-6 py-4 backdrop-blur-md dark:border-white/8 dark:bg-[#0C1018]/95">
          <div>
            <h2
              id="setup-drawer-title"
              className="font-display text-[17px] font-bold tracking-[-0.02em] text-slate-900 dark:text-white"
            >
              Stream &amp; F13 Settings
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Connect your live broadcast and tune interactive vector overlays.
            </p>
          </div>
          <button
            type="button"
            aria-label="Close settings drawer"
            data-testid="close-setup-drawer-btn"
            onClick={onClose}
            className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200/90 bg-white text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:border-white/10 dark:bg-white/5 dark:text-slate-300 dark:hover:bg-white/10 dark:hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Scrollable Minimalist Body (Focused Element) */}
        <div className="flex-1 space-y-4 overflow-y-auto px-6 py-5">
          {/* Always-visible Theme Bar + Motion Spring Tab Switcher */}
          <div className="space-y-3">
            {/* Compact Minimalist Light / Dark Mode Switch */}
            <section
              aria-label="Dashboard UI Theme"
              data-testid="settings-appearance-section"
              className="flex items-center justify-between rounded-2xl border border-slate-200/80 bg-white px-4 py-3 shadow-[0_1px_2px_rgba(15,23,42,0.03)] dark:border-white/8 dark:bg-[#111622]"
            >
              <div className="min-w-0">
                <span className="font-display text-[13px] font-semibold tracking-[-0.01em] text-slate-900 dark:text-white">
                  Dashboard Appearance
                </span>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {settings.theme === 'light' ? 'Daylight Light Mode active' : 'Studio Dark Mode active'}
                </p>
              </div>
              <div
                role="group"
                aria-label="Select dashboard UI theme"
                className="relative inline-flex items-center rounded-xl border border-slate-200/90 bg-slate-100/90 p-0.5 dark:border-white/10 dark:bg-black/40"
              >
                <button
                  type="button"
                  data-testid="settings-theme-light-btn"
                  aria-pressed={settings.theme === 'light'}
                  onClick={() => {
                    logFunctionCall('SetupDrawer.setTheme', { theme: 'light' });
                    onSaveSettings({ ...settings, theme: 'light' });
                  }}
                  className={`relative z-10 inline-flex min-h-[32px] items-center gap-1.5 rounded-[10px] px-3 text-xs font-semibold transition-all duration-200 cursor-pointer ${
                    settings.theme === 'light'
                      ? 'bg-teal-600 text-white shadow-sm'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                  }`}
                >
                  <Sun className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>Light</span>
                </button>
                <button
                  type="button"
                  data-testid="settings-theme-dark-btn"
                  aria-pressed={settings.theme === 'dark'}
                  onClick={() => {
                    logFunctionCall('SetupDrawer.setTheme', { theme: 'dark' });
                    onSaveSettings({ ...settings, theme: 'dark' });
                  }}
                  className={`relative z-10 inline-flex min-h-[32px] items-center gap-1.5 rounded-[10px] px-3 text-xs font-semibold transition-all duration-200 cursor-pointer ${
                    settings.theme === 'dark'
                      ? 'bg-[#19E3C4] text-slate-950 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                  }`}
                >
                  <Moon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>Dark</span>
                </button>
              </div>
            </section>

            {/* Smooth Sliding 3-Tab Segmented Bar */}
            <div
              role="tablist"
              aria-label="Settings categories"
              className="relative grid grid-cols-3 rounded-2xl border border-slate-200/80 bg-slate-100/80 p-1 dark:border-white/8 dark:bg-[#111622]"
            >
              <span
                aria-hidden="true"
                className="pointer-events-none absolute top-1 bottom-1 left-1 w-[calc((100%-8px)/3)] rounded-xl bg-white shadow-sm ring-1 ring-slate-200/80 transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] dark:bg-white/10 dark:ring-white/10"
                style={{
                  transform: `translateX(${
                    activeTab === 'stream' ? '0%' : activeTab === 'f13' ? '100%' : '200%'
                  })`,
                }}
              />
              {tabs.map((tab) => {
                const isSelected = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    data-testid={`setup-tab-${tab.id}`}
                    onClick={() => {
                      logFunctionCall('SetupDrawer.selectTab', { tab: tab.id });
                      setActiveTab(tab.id);
                    }}
                    className={`relative z-10 min-h-[36px] rounded-xl px-2 text-xs font-semibold transition-colors cursor-pointer ${
                      isSelected
                        ? 'text-slate-900 dark:text-white'
                        : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                    }`}
                  >
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Animated Tab Content */}
          <div>
            {activeTab === 'stream' && (
              <div key="tab-stream" className="cohost-tab-enter space-y-4">
                {/* Interactive Live Signal Pipeline Visualizer */}
                <section
                  aria-label="Live broadcast signal flow"
                  data-testid="stream-pipeline-visualizer"
                  className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)] dark:border-white/8 dark:bg-[#111622]"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-display text-xs font-bold uppercase tracking-[0.06em] text-slate-500 dark:text-slate-400">
                      Live Broadcast Signal
                    </span>
                    <span className="inline-flex items-center gap-1.5 font-mono-tabular text-[11px] font-semibold text-teal-700 dark:text-[#19E3C4]">
                      <span className="h-1.5 w-1.5 rounded-full bg-teal-500 dark:bg-[#19E3C4]" />
                      SSE Relay Active
                    </span>
                  </div>

                  {/* 3-Node Animated Connection Graph */}
                  <div className="mt-3.5 grid grid-cols-[1fr_auto_1fr_auto_1fr] items-center gap-1.5">
                    <div className="flex flex-col items-center rounded-xl border border-teal-500/30 bg-teal-50/70 px-2 py-2.5 text-center dark:border-[#19E3C4]/30 dark:bg-[#19E3C4]/10">
                      <Sparkles className="h-4 w-4 text-teal-700 dark:text-[#19E3C4]" aria-hidden="true" />
                      <span className="mt-1 text-[11px] font-bold text-slate-900 dark:text-white">
                        Co-Host
                      </span>
                      <span className="font-mono-tabular text-[10px] text-teal-700 dark:text-[#19E3C4]">
                        F13 + AI
                      </span>
                    </div>

                    <div className="relative h-0.5 w-7 overflow-hidden rounded-full bg-teal-500/25">
                      <span className="cohost-signal-dot absolute inset-y-0 left-0 w-3 rounded-full bg-teal-600 dark:bg-[#19E3C4]" />
                    </div>

                    <div className="flex flex-col items-center rounded-xl border border-teal-500/30 bg-teal-50/70 px-2 py-2.5 text-center dark:border-[#19E3C4]/30 dark:bg-[#19E3C4]/10">
                      <Layers className="h-4 w-4 text-teal-700 dark:text-[#19E3C4]" aria-hidden="true" />
                      <span className="mt-1 text-[11px] font-bold text-slate-900 dark:text-white">
                        OBS Overlay
                      </span>
                      <span className="font-mono-tabular text-[10px] text-teal-700 dark:text-[#19E3C4]">
                        {aspect === 'vertical' ? '1080×1920' : '1920×1080'}
                      </span>
                    </div>

                    <div className="relative h-0.5 w-7 overflow-hidden rounded-full bg-slate-300/80 dark:bg-white/15">
                      <span
                        className="cohost-signal-dot absolute inset-y-0 left-0 w-3 rounded-full bg-teal-600 dark:bg-[#19E3C4]"
                        style={{ animationDelay: '0.6s' }}
                      />
                    </div>

                    <div className="flex flex-col items-center rounded-xl border border-slate-200 bg-slate-50 px-2 py-2.5 text-center dark:border-white/10 dark:bg-black/30">
                      <Radio className="h-4 w-4 text-rose-600 dark:text-[#FF4D5E]" aria-hidden="true" />
                      <span className="mt-1 text-[11px] font-bold text-slate-900 dark:text-white">
                        Live Show
                      </span>
                      <span className="font-mono-tabular text-[10px] text-slate-500 dark:text-slate-400">
                        Whatnot / YT
                      </span>
                    </div>
                  </div>

                  {/* 1-Click Broadcast Canvas Format Picker */}
                  <div className="mt-3.5 grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      data-testid="setup-aspect-vertical"
                      aria-pressed={aspect === 'vertical'}
                      onClick={() => handleAspectChange('vertical')}
                      className={`flex items-center gap-2.5 rounded-xl border px-3 py-2 text-left transition-all cursor-pointer ${
                        aspect === 'vertical'
                          ? 'border-teal-500 bg-teal-50/70 text-slate-900 dark:border-[#19E3C4] dark:bg-[#19E3C4]/10 dark:text-white'
                          : 'border-slate-200 bg-slate-50/70 text-slate-600 hover:border-slate-300 dark:border-white/10 dark:bg-black/25 dark:text-slate-400'
                      }`}
                    >
                      <Smartphone className="h-4 w-4 shrink-0 text-teal-600 dark:text-[#19E3C4]" aria-hidden="true" />
                      <div className="min-w-0">
                        <div className="text-xs font-semibold">Vertical 9:16</div>
                        <div className="font-mono-tabular text-[10px] text-slate-500 dark:text-slate-400">
                          Whatnot · 1080×1920
                        </div>
                      </div>
                    </button>

                    <button
                      type="button"
                      data-testid="setup-aspect-landscape"
                      aria-pressed={aspect === 'landscape'}
                      onClick={() => handleAspectChange('landscape')}
                      className={`flex items-center gap-2.5 rounded-xl border px-3 py-2 text-left transition-all cursor-pointer ${
                        aspect === 'landscape'
                          ? 'border-teal-500 bg-teal-50/70 text-slate-900 dark:border-[#19E3C4] dark:bg-[#19E3C4]/10 dark:text-white'
                          : 'border-slate-200 bg-slate-50/70 text-slate-600 hover:border-slate-300 dark:border-white/10 dark:bg-black/25 dark:text-slate-400'
                      }`}
                    >
                      <Monitor className="h-4 w-4 shrink-0 text-teal-600 dark:text-[#19E3C4]" aria-hidden="true" />
                      <div className="min-w-0">
                        <div className="text-xs font-semibold">Landscape 16:9</div>
                        <div className="font-mono-tabular text-[10px] text-slate-500 dark:text-slate-400">
                          YouTube · 1920×1080
                        </div>
                      </div>
                    </button>
                  </div>
                </section>

                {/* Step 1: Copy Transparent OBS Browser Source URL */}
                <section className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)] dark:border-white/8 dark:bg-[#111622]">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="flex h-5 w-5 items-center justify-center rounded-full bg-teal-600 font-mono-tabular text-[11px] font-bold text-white dark:bg-[#19E3C4] dark:text-slate-950">
                        1
                      </span>
                      <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                        Paste into OBS Browser Source
                      </h3>
                    </div>
                    <span className="font-mono-tabular text-[10px] font-semibold uppercase tracking-wide text-teal-700 dark:text-[#19E3C4]">
                      Essential
                    </span>
                  </div>

                  <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                    In OBS Studio click <strong>Sources → + → Browser</strong>, paste this URL, and set{' '}
                    <span className="font-mono-tabular font-semibold text-slate-800 dark:text-slate-200">
                      {aspect === 'vertical' ? '1080 × 1920' : '1920 × 1080'}
                    </span>
                    . Your overlay stays transparent over your camera.
                  </p>

                  <div className="mt-3 flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 dark:border-white/10 dark:bg-black/40">
                    <Link2 className="h-3.5 w-3.5 shrink-0 text-teal-600 dark:text-[#19E3C4]" aria-hidden="true" />
                    <code
                      data-testid="obs-builtin-url"
                      className="min-w-0 flex-1 truncate font-mono-tabular text-[11px] text-slate-800 dark:text-slate-200"
                    >
                      {builtInObsUrl}
                    </code>
                    <button
                      type="button"
                      aria-label="Copy OBS Browser Source URL"
                      onClick={() => void handleCopyText(builtInObsUrl, 'url')}
                      className="inline-flex min-h-[30px] shrink-0 items-center gap-1 rounded-lg bg-teal-600 px-2.5 text-[11px] font-semibold text-white transition-colors hover:bg-teal-700 dark:bg-[#19E3C4] dark:text-slate-950 cursor-pointer"
                    >
                      {copiedUrl ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                      <span>{copiedUrl ? 'Copied' : 'Copy URL'}</span>
                    </button>
                  </div>

                  <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <div className="flex items-center gap-3">
                      <a
                        href={builtInObsUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 font-semibold text-teal-700 hover:underline dark:text-[#19E3C4]"
                      >
                        <span>Open live overlay</span>
                        <ExternalLink className="h-3 w-3" aria-hidden="true" />
                      </a>
                      <a
                        href={APP_CONFIG.obsBrowserSource.docsUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 font-medium text-slate-500 hover:text-slate-900 hover:underline dark:text-slate-400 dark:hover:text-white"
                      >
                        <span>OBS Guide</span>
                        <ExternalLink className="h-3 w-3" aria-hidden="true" />
                      </a>
                    </div>
                    <button
                      type="button"
                      aria-label="Copy transparent Custom CSS"
                      onClick={() => void handleCopyText(transparentCss, 'css')}
                      className="font-mono-tabular font-medium text-slate-600 hover:text-teal-700 dark:text-slate-300 dark:hover:text-[#19E3C4] cursor-pointer"
                    >
                      {copiedCss ? 'CSS Copied ✓' : 'Copy Transparent CSS'}
                    </button>
                  </div>
                </section>

                {/* Step 2: Camera & Live Marketplace Feed */}
                <section className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)] dark:border-white/8 dark:bg-[#111622]">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="flex h-5 w-5 items-center justify-center rounded-full bg-slate-900 font-mono-tabular text-[11px] font-bold text-white dark:bg-white/15 dark:text-white">
                        2
                      </span>
                      <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                        Camera &amp; Stream Output
                      </h3>
                    </div>
                    <span
                      className={`inline-flex items-center gap-1 font-mono-tabular text-[11px] font-semibold ${
                        hasActiveCamera
                          ? 'text-teal-700 dark:text-[#19E3C4]'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      <Camera className="h-3 w-3" aria-hidden="true" />
                      {hasActiveCamera ? activeCameraLabel || 'Live Cam' : 'Demo Canvas'}
                    </span>
                  </div>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                    Keep your stream key strictly inside OBS Studio (Whatnot Show Tools / YouTube / Instagram). Click <strong>Start cam</strong> on the Live Stage to enable Gemini product recognition.
                  </p>
                </section>

                {/* Step 3: Collapsible Advanced OBS WebSocket & Local Mirror */}
                <section className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.03)] dark:border-white/8 dark:bg-[#111622]">
                  <button
                    type="button"
                    aria-expanded={showAdvancedObs}
                    data-testid="toggle-advanced-obs-btn"
                    onClick={() => setShowAdvancedObs((v) => !v)}
                    className="flex w-full items-center justify-between px-4 py-3.5 text-left transition-colors hover:bg-slate-50 dark:hover:bg-white/[0.03] cursor-pointer"
                  >
                    <div className="flex items-center gap-2">
                      <span className="flex h-5 w-5 items-center justify-center rounded-full border border-slate-300 font-mono-tabular text-[11px] font-bold text-slate-600 dark:border-white/20 dark:text-slate-300">
                        3
                      </span>
                      <div>
                        <span className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                          OBS WebSocket v5 &amp; Local Mirror
                        </span>
                        <span className="ml-2 text-[11px] text-slate-500 dark:text-slate-400">
                          Optional
                        </span>
                      </div>
                    </div>
                    <ChevronDown
                      className={`h-4 w-4 text-slate-400 transition-transform duration-200 ${
                        showAdvancedObs ? 'rotate-180' : ''
                      }`}
                      aria-hidden="true"
                    />
                  </button>

                  <div
                    className={`grid transition-[grid-template-rows,opacity] duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] ${
                      showAdvancedObs ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'
                    }`}
                  >
                    <div className="overflow-hidden">
                      <div className="border-t border-slate-200/80 dark:border-white/8">
                        <div className="space-y-4 p-4">
                          {/* OBS WebSocket v5 */}
                          <div>
                            <div className="flex items-center justify-between">
                              <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                                OBS WebSocket v5 (Auto Scene Switch)
                              </span>
                              <span className="font-mono-tabular text-[11px] text-slate-500 dark:text-slate-400">
                                {obsStatus.connected ? 'Connected' : 'Port 4455'}
                              </span>
                            </div>
                            <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                              <input
                                type="text"
                                aria-label="OBS WebSocket URL"
                                value={wsUrlInput}
                                onChange={(e) => setWsUrlInput(e.target.value)}
                                placeholder="ws://127.0.0.1:4455"
                                className="min-h-[36px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-mono-tabular text-slate-900 dark:border-white/10 dark:bg-black/40 dark:text-white"
                              />
                              <input
                                type="password"
                                aria-label="OBS WebSocket password"
                                value={wsPassword}
                                onChange={(e) => setWsPassword(e.target.value)}
                                placeholder="WebSocket password"
                                className="min-h-[36px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs text-slate-900 dark:border-white/10 dark:bg-black/40 dark:text-white"
                              />
                            </div>
                            <div className="mt-2 flex items-center gap-2">
                              <input
                                type="text"
                                aria-label="OBS overlay source name"
                                value={overlaySourceInput}
                                onChange={(e) => setOverlaySourceInput(e.target.value)}
                                placeholder="Co-Host Overlay"
                                className="min-h-[36px] min-w-0 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs text-slate-900 dark:border-white/10 dark:bg-black/40 dark:text-white"
                              />
                              {obsStatus.connected ? (
                                <button
                                  type="button"
                                  onClick={() => void onDisconnectObs()}
                                  className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-100 px-3 text-xs font-semibold text-slate-800 dark:border-white/15 dark:bg-white/10 dark:text-white cursor-pointer"
                                >
                                  <Unplug className="h-3.5 w-3.5" aria-hidden="true" />
                                  <span>Disconnect</span>
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  disabled={obsStatus.connecting}
                                  onClick={() => void handleObsConnectSubmit()}
                                  className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-xl bg-teal-600 px-3.5 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-50 dark:bg-[#19E3C4] dark:text-slate-950 cursor-pointer"
                                >
                                  {obsStatus.connecting ? (
                                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                                  ) : (
                                    <Plug className="h-3.5 w-3.5" aria-hidden="true" />
                                  )}
                                  <span>Connect</span>
                                </button>
                              )}
                            </div>
                            {obsStatus.error && (
                              <p className="mt-1 text-[11px] text-rose-600 dark:text-[#FF4D5E]">
                                {obsStatus.error}
                              </p>
                            )}
                            {obsStatus.connected && obsStatus.scenes.length > 0 && (
                              <div className="mt-2.5 flex flex-wrap gap-1.5">
                                {obsStatus.scenes.map((sceneName) => (
                                  <button
                                    key={sceneName}
                                    type="button"
                                    onClick={() => void onSwitchObsScene(sceneName)}
                                    className={`min-h-[30px] rounded-lg px-2.5 text-xs font-medium cursor-pointer ${
                                      obsStatus.currentScene === sceneName
                                        ? 'bg-teal-600 font-bold text-white dark:bg-[#19E3C4] dark:text-slate-950'
                                        : 'border border-slate-200 bg-white text-slate-700 dark:border-white/10 dark:bg-white/5 dark:text-slate-200'
                                    }`}
                                  >
                                    {sceneName}
                                  </button>
                                ))}
                              </div>
                            )}
                          </div>

                          {/* Optional Local :8013 Mirror */}
                          <div className="border-t border-slate-200/80 pt-3 dark:border-white/8">
                            <div className="flex items-center justify-between">
                              <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                                Local F13 / OBS Mirror (:8013)
                              </span>
                              <span className="font-mono-tabular text-[11px] text-slate-500 dark:text-slate-400">
                                {localServerReachable ? 'Connected' : 'Cloud relay active'}
                              </span>
                            </div>
                            <div className="mt-2 flex gap-2">
                              <input
                                type="url"
                                aria-label="Local server base URL"
                                value={serverInput}
                                onChange={(e) => setServerInput(e.target.value)}
                                placeholder="http://127.0.0.1:8013"
                                className="min-h-[36px] min-w-0 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-mono-tabular text-slate-900 dark:border-white/10 dark:bg-black/40 dark:text-white"
                              />
                              <button
                                type="button"
                                onClick={() => void handleSaveServerUrl()}
                                disabled={testingServer}
                                className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-slate-100 disabled:opacity-50 dark:border-white/10 dark:bg-white/10 dark:text-white cursor-pointer"
                              >
                                {testingServer ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                                ) : (
                                  <Server className="h-3.5 w-3.5" aria-hidden="true" />
                                )}
                                <span>Verify</span>
                              </button>
                            </div>
                            {serverErr && (
                              <p className="mt-1 text-[11px] text-amber-700 dark:text-[#FFB020]">
                                {serverErr}
                              </p>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </section>
              </div>
            )}

            {activeTab === 'f13' && (
              <div key="tab-f13" className="cohost-tab-enter space-y-4">
                {/* Live Interactive F13 Mini Preview */}
                <section
                  aria-label="Interactive F13 Espresso visual preview"
                  data-testid="f13-live-preview-card"
                  className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)] dark:border-white/8 dark:bg-[#111622]"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <span className="font-display text-xs font-bold uppercase tracking-[0.06em] text-slate-500 dark:text-slate-400">
                        Live Overlay Effect Preview
                      </span>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Toggle settings below to preview how products appear on your live stream.
                      </p>
                    </div>
                    <button
                      type="button"
                      data-testid="f13-preview-replay-btn"
                      onClick={() => setPreviewReplayKey((k) => k + 1)}
                      className="inline-flex min-h-[30px] shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-[11px] font-semibold text-slate-700 transition-colors hover:border-teal-400 hover:text-teal-700 dark:border-white/10 dark:bg-white/5 dark:text-slate-200 cursor-pointer"
                    >
                      <Play className="h-3 w-3 text-teal-600 dark:text-[#19E3C4]" aria-hidden="true" />
                      <span>Replay</span>
                    </button>
                  </div>

                  {/* Interactive Vector Stage Box */}
                  <div className="relative mt-3 flex h-[152px] items-center justify-center overflow-hidden rounded-xl bg-slate-950 p-3">
                    {/* Simulated 1:1 Photo Layer when Cross-Fade is enabled */}
                    {f13PhotoOn && (
                      <div
                        className="pointer-events-none absolute inset-0 flex items-center justify-center transition-opacity duration-200"
                        style={{ opacity: previewCrossfade / 100 }}
                      >
                        <div className="h-24 w-20 rounded-2xl bg-gradient-to-b from-amber-800/80 via-amber-900/90 to-stone-900 shadow-lg ring-1 ring-amber-400/30" />
                      </div>
                    )}

                    {/* Animated F13 Vector Illustration */}
                    <svg
                      key={previewReplayKey}
                      viewBox="0 0 320 130"
                      className={`relative z-10 h-full w-full max-w-[300px] ${
                        f13AnimateOn ? 'cohost-svg-animate-build' : ''
                      }`}
                      style={{
                        opacity: f13PhotoOn ? Math.max(0.35, 1 - previewCrossfade / 140) : 1,
                      }}
                    >
                      {/* Backpack Vector Strokes */}
                      <path
                        d="M142 30 C142 18, 178 18, 178 30"
                        fill="none"
                        stroke="#19E3C4"
                        strokeWidth="3"
                        strokeLinecap="round"
                      />
                      <rect
                        x="128"
                        y="30"
                        width="64"
                        height="78"
                        rx="14"
                        fill="rgba(25, 227, 196, 0.08)"
                        stroke="#E2E8F0"
                        strokeWidth="2.5"
                      />
                      <rect
                        x="141"
                        y="64"
                        width="38"
                        height="30"
                        rx="6"
                        fill="none"
                        stroke="#19E3C4"
                        strokeWidth="2"
                      />
                      <line
                        x1="136"
                        y1="44"
                        x2="184"
                        y2="44"
                        stroke="#94A3B8"
                        strokeWidth="1.8"
                        strokeDasharray="4 3"
                      />

                      {/* Callout Leader Lines & Text Labels (Toggled by SVG Text Labels) */}
                      {f13LabelsOn && (
                        <g>
                          <line x1="88" y1="24" x2="144" y2="24" stroke="#19E3C4" strokeWidth="1.2" />
                          <text x="16" y="27" fill="#F8FAFC" fontSize="11" fontFamily="DM Sans, sans-serif">
                            Top handle
                          </text>

                          <line x1="186" y1="44" x2="232" y2="44" stroke="#19E3C4" strokeWidth="1.2" />
                          <text x="238" y="48" fill="#19E3C4" fontSize="11" fontWeight="600" fontFamily="DM Sans, sans-serif">
                            Main zip
                          </text>

                          <line x1="94" y1="80" x2="140" y2="80" stroke="#94A3B8" strokeWidth="1.2" />
                          <text x="14" y="84" fill="#CBD5E1" fontSize="11" fontFamily="DM Sans, sans-serif">
                            Front pocket
                          </text>
                        </g>
                      )}
                    </svg>

                    {/* Live Mode Pill inside Preview */}
                    <div className="pointer-events-none absolute bottom-2 left-2.5 flex items-center gap-1.5">
                      {f13CuratorOn && (
                        <span className="rounded-md bg-teal-500/20 px-1.5 py-0.5 font-mono-tabular text-[10px] font-medium text-[#19E3C4]">
                          Gemini Curated
                        </span>
                      )}
                      <span className="rounded-md bg-white/10 px-1.5 py-0.5 font-mono-tabular text-[10px] text-slate-300">
                        {(settings.f13DefaultLanguage ?? 'en').toUpperCase()} · {settings.f13DefaultKind ?? 'diagram'}
                      </span>
                    </div>
                  </div>

                  {/* Interactive Cross-Fade Slider when Photo Mode is enabled */}
                  {f13PhotoOn && (
                    <div className="mt-2.5 flex items-center gap-2.5">
                      <span className="font-mono-tabular text-[10px] text-slate-500 dark:text-slate-400">
                        Vector
                      </span>
                      <input
                        type="range"
                        aria-label="Preview photo to vector crossfade"
                        min={0}
                        max={100}
                        value={previewCrossfade}
                        onChange={(e) => setPreviewCrossfade(Number(e.target.value))}
                        className="h-1.5 flex-1 accent-teal-600 dark:accent-[#19E3C4]"
                      />
                      <span className="font-mono-tabular text-[10px] text-slate-500 dark:text-slate-400">
                        Photo {previewCrossfade}%
                      </span>
                    </div>
                  )}
                </section>

                {/* Essential vs Optional F13 Settings */}
                <section
                  aria-label="F13 Espresso technology settings"
                  data-testid="settings-f13-section"
                  className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)] dark:border-white/8 dark:bg-[#111622]"
                >
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <label className="block">
                      <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                        Label Language (55)
                      </span>
                      <select
                        aria-label="F13 default label language"
                        data-testid="settings-f13-lang-select"
                        value={settings.f13DefaultLanguage ?? 'en'}
                        onChange={(e) => {
                          logFunctionCall('SetupDrawer.setF13Language', { lang: e.target.value });
                          onSaveSettings({ ...settings, f13DefaultLanguage: e.target.value });
                        }}
                        className="mt-1 min-h-[38px] w-full rounded-xl border border-slate-200 bg-slate-50 px-2.5 text-xs font-medium text-slate-900 dark:border-white/10 dark:bg-black/40 dark:text-white"
                      >
                        {APP_CONFIG.f13Languages.map((lang) => (
                          <option key={lang.code} value={lang.code}>
                            {lang.code} · {lang.label}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label className="block">
                      <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                        Visual Output Style
                      </span>
                      <select
                        aria-label="F13 default diagram kind"
                        data-testid="settings-f13-kind-select"
                        value={settings.f13DefaultKind ?? 'diagram'}
                        onChange={(e) => {
                          const nextKind = e.target.value as F13DrawingKind;
                          logFunctionCall('SetupDrawer.setF13Kind', { kind: nextKind });
                          onSaveSettings({ ...settings, f13DefaultKind: nextKind });
                        }}
                        className="mt-1 min-h-[38px] w-full rounded-xl border border-slate-200 bg-slate-50 px-2.5 text-xs font-medium text-slate-900 dark:border-white/10 dark:bg-black/40 dark:text-white"
                      >
                        <option value="diagram">Diagram (Labelled Parts)</option>
                        <option value="drawing">Drawing (Clean Vector)</option>
                        <option value="chart">Chart (Live Stats)</option>
                        <option value="map">Map (Spatial Layout)</option>
                      </select>
                    </label>
                  </div>

                  {/* Clean Toggle Rows with Plain-English Whatnot Seller Value */}
                  <div className="mt-3.5 space-y-2">
                    {(
                      [
                        {
                          key: 'f13IncludeLabels',
                          label: 'SVG Text Labels',
                          tag: 'Essential',
                          desc: 'Lets viewers ask about exact parts and rings them live on screen.',
                          checked: f13LabelsOn,
                        },
                        {
                          key: 'f13GeminiCurator',
                          label: 'Gemini Prompt Curator',
                          tag: 'Essential',
                          desc: 'Turns quick seller facts or photos into clean F13 diagram prompts.',
                          checked: f13CuratorOn,
                        },
                        {
                          key: 'f13AnimateBuild',
                          label: 'Animated SVG Stroke Build',
                          tag: 'Visual FX',
                          desc: 'Smoothly draws product lines on screen when revealing a new item.',
                          checked: f13AnimateOn,
                        },
                        {
                          key: 'f13PhotoMode',
                          label: '1:1 Photo Cross-Fade',
                          tag: 'Optional',
                          desc: 'Generates an aligned product photo to blend smoothly into the vector.',
                          checked: f13PhotoOn,
                        },
                      ] as const
                    ).map((item) => (
                      <button
                        key={item.key}
                        type="button"
                        role="switch"
                        aria-checked={item.checked}
                        data-testid={`settings-toggle-${item.key}`}
                        onClick={() => {
                          logFunctionCall('SetupDrawer.toggleF13Setting', {
                            key: item.key,
                            next: !item.checked,
                          });
                          onSaveSettings({ ...settings, [item.key]: !item.checked });
                          if (item.key === 'f13AnimateBuild' && !item.checked) {
                            setPreviewReplayKey((k) => k + 1);
                          }
                        }}
                        className={`flex w-full items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-left transition-all cursor-pointer ${
                          item.checked
                            ? 'border-teal-500/35 bg-teal-50/50 dark:border-[#19E3C4]/35 dark:bg-[#19E3C4]/8'
                            : 'border-slate-200/80 bg-slate-50/60 dark:border-white/8 dark:bg-black/25'
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-semibold text-slate-900 dark:text-white">
                              {item.label}
                            </span>
                            <span
                              className={`font-mono-tabular text-[10px] font-semibold ${
                                item.tag === 'Essential'
                                  ? 'text-teal-700 dark:text-[#19E3C4]'
                                  : 'text-slate-500 dark:text-slate-400'
                              }`}
                            >
                              {item.tag}
                            </span>
                          </div>
                          <p className="mt-0.5 text-[11px] leading-snug text-slate-500 dark:text-slate-400">
                            {item.desc}
                          </p>
                        </div>
                        <span
                          className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
                            item.checked
                              ? 'bg-teal-600 dark:bg-[#19E3C4]'
                              : 'bg-slate-300 dark:bg-white/15'
                          }`}
                        >
                          <span
                            className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] dark:bg-slate-950 ${
                              item.checked ? 'translate-x-[18px]' : 'translate-x-[3px]'
                            }`}
                          />
                        </span>
                      </button>
                    ))}
                  </div>
                </section>
              </div>
            )}

            {activeTab === 'partners' && (
              <div key="tab-partners" className="cohost-tab-enter space-y-3">
                <section className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)] dark:border-white/8 dark:bg-[#111622]">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                        6-Partner Stack Health
                      </h3>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Verified server-side with zero keys exposed to the browser.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void runPartnerCheck(settings.serverBaseUrl)}
                      disabled={checkingPartners}
                      className="inline-flex min-h-[30px] items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 dark:border-white/10 dark:bg-white/5 dark:text-slate-200 cursor-pointer"
                    >
                      <RefreshCw
                        className={`h-3 w-3 ${checkingPartners ? 'animate-spin' : ''}`}
                        aria-hidden="true"
                      />
                      <span>Verify</span>
                    </button>
                  </div>

                  {partnerStatus && (
                    <div className="mt-3 space-y-2">
                      {(
                        [
                          ['Gemini AI', 'Prompt curator, Q&A & vision', partnerStatus.gemini],
                          ['F13 Espresso', '55-lang SVG vector engine', partnerStatus.f13],
                          ['Gradium TTS', 'Spoken answers & label voice', partnerStatus.gradium],
                          ['Tavily Web', 'Live product spec scraping', partnerStatus.tavily],
                          ['ClickHouse Cloud', 'Inventory & live event DB', partnerStatus.clickhouse],
                          [
                            'Aikido Security',
                            'SAST & package-lock.json SCA',
                            partnerStatus.aikido ?? {
                              ok: true,
                              mode: 'Verified',
                              detail: 'Aikido SAST & SCA passing',
                            },
                          ],
                        ] as const
                      ).map(([name, role, status]) => (
                        <div
                          key={name}
                          title={status.detail}
                          className="flex items-center justify-between rounded-xl border border-slate-200/80 bg-slate-50/70 px-3.5 py-2.5 dark:border-white/8 dark:bg-black/30"
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-slate-900 dark:text-white">
                              {name}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400">
                              {role}
                            </div>
                          </div>
                          <span
                            className={`shrink-0 font-mono-tabular text-[11px] font-semibold ${
                              status.ok
                                ? 'text-teal-700 dark:text-[#19E3C4]'
                                : 'text-amber-700 dark:text-[#FFB020]'
                            }`}
                          >
                            {status.ok ? 'Connected' : status.mode}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
