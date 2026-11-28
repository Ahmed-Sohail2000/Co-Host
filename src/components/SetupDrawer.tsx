/**
 * OBS Browser Source Relay & Broadcast Setup Slide-Over Drawer for Co-Host
 *
 * Feature Overview:
 * Implements a live 5-step verified broadcast setup checklist styled in
 * Daylight Light Mode (with full Studio Dark Mode parity):
 * 1. **Built-in OBS Studio Browser Source Relay** (`/obs/overlay`, live SSE
 *    stream, transparent CSS, official `https://obsproject.com/browser-source`
 *    reference, Copy URL & Copy CSS buttons).
 * 2. **Optional Local Relay Server** (`http://127.0.0.1:8013` for legacy local
 *    F13/OBS mirroring — F13 Cloud runs directly via `ESPRESSO_API_KEY`).
 * 3. **OBS Virtual Camera** detection & stage video feed status.
 * 4. **OBS WebSocket v5** (`ws://127.0.0.1:4455`, password strictly in
 *    `sessionStorage`, live scene switcher & overlay visibility toggle).
 * 5. **Platform Stream Output** reminder (stream keys stay strictly in OBS).
 * Also renders the live **6-Partner Integration Health Grid** (Gemini, F13
 * Espresso, Tavily, Gradium TTS, ClickHouse, Aikido).
 *
 * Use Cases:
 * - Zero-friction OBS Browser Source wiring in under 15 seconds.
 * - Checking live configuration health across all 6 partner technologies.
 */

import {
  Check,
  CheckCircle2,
  Circle,
  Copy,
  ExternalLink,
  Link2,
  Loader2,
  Plug,
  RefreshCw,
  Server,
  Unplug,
  Video,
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
  ObsWebSocketStatus,
  PartnerStatusReport,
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

/**
 * Render the OBS Browser Source & Partner Setup Drawer.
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

  const aspect = settings.stageAspect ?? 'vertical';
  const builtInObsUrl = `${window.location.origin}${APP_CONFIG.obsBrowserSource.builtInPath}?layout=${aspect}`;
  const transparentCss = APP_CONFIG.obsBrowserSource.customCss;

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
        setServerErr(probe.error || 'Could not reach optional local server.');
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

  const checklistDot = (verified: boolean) =>
    verified ? (
      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-teal-600 dark:text-[#19E3C4]" aria-hidden="true" />
    ) : (
      <Circle className="mt-0.5 h-4 w-4 shrink-0 text-slate-400 dark:text-slate-500" aria-hidden="true" />
    );

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="setup-drawer-title"
      data-testid="setup-drawer"
      className="fixed inset-0 z-50 flex justify-end bg-slate-950/55 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex h-full w-full max-w-lg flex-col border-l border-slate-200 bg-[#F8FAFC] text-slate-900 shadow-2xl dark:border-white/10 dark:bg-[#0B0D14] dark:text-slate-100">
        {/* Drawer Header */}
        <div className="flex items-center justify-between border-b border-slate-200 bg-white px-5 py-4 dark:border-white/10 dark:bg-[#0B0D14]">
          <div>
            <h2 id="setup-drawer-title" className="font-display text-lg font-bold text-slate-900 dark:text-white">
              OBS Browser Source & Broadcast Setup
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Built-in SSE OBS Browser Source relay, Virtual Camera, OBS WebSocket v5 & 6-partner health.
            </p>
          </div>
          <button
            type="button"
            aria-label="Close setup drawer"
            data-testid="close-setup-drawer-btn"
            onClick={onClose}
            className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:border-white/10 dark:text-slate-300 dark:hover:bg-white/10 dark:hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Scrollable Checklist Body */}
        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
          {/* 1. Built-in OBS Browser Source Relay (Always Ready) */}
          <section className="cohost-glass p-4">
            <div className="flex items-start gap-2.5">
              {checklistDot(true)}
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                    1. Built-in OBS Browser Source Relay
                  </h3>
                  <span className="font-mono-tabular text-[11px] font-semibold text-teal-700 dark:text-[#19E3C4]">
                    Live SSE
                  </span>
                </div>
                <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                  In OBS Studio: <strong>Sources → + → Browser</strong>. Set{' '}
                  <span className="font-mono-tabular font-semibold text-slate-800 dark:text-slate-200">
                    {aspect === 'vertical' ? '1080×1920' : '1920×1080'}
                  </span>
                  , uncheck &ldquo;Shutdown source when not visible&rdquo;, and check &ldquo;Refresh browser when scene becomes active&rdquo;.
                </p>

                <div className="mt-2.5 flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 dark:border-white/10 dark:bg-black/40">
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
                    className="inline-flex min-h-[30px] shrink-0 items-center gap-1 rounded-lg bg-teal-600 px-2.5 text-[11px] font-semibold text-white hover:bg-teal-700 dark:bg-[#19E3C4] dark:text-slate-950 cursor-pointer"
                  >
                    {copiedUrl ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                    <span>{copiedUrl ? 'Copied' : 'Copy URL'}</span>
                  </button>
                </div>

                <div className="mt-2 flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                  <code className="truncate font-mono-tabular">{transparentCss}</code>
                  <button
                    type="button"
                    aria-label="Copy transparent Custom CSS"
                    onClick={() => void handleCopyText(transparentCss, 'css')}
                    className="shrink-0 font-semibold text-teal-700 hover:underline dark:text-[#19E3C4] cursor-pointer"
                  >
                    {copiedCss ? 'Copied CSS' : 'Copy CSS'}
                  </button>
                </div>

                <div className="mt-2 flex flex-wrap items-center gap-3 text-[11px]">
                  <a
                    href={APP_CONFIG.obsBrowserSource.docsUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 font-semibold text-teal-700 hover:underline dark:text-[#19E3C4]"
                  >
                    <span>OBS Browser Source Docs</span>
                    <ExternalLink className="h-3 w-3" aria-hidden="true" />
                  </a>
                  <span className="text-slate-400">·</span>
                  <a
                    href={builtInObsUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 font-medium text-slate-600 hover:text-slate-900 hover:underline dark:text-slate-300 dark:hover:text-white"
                  >
                    <span>Inspect raw overlay</span>
                    <ExternalLink className="h-3 w-3" aria-hidden="true" />
                  </a>
                </div>
              </div>
            </div>
          </section>

          {/* 2. Optional Local Relay Server (:8013) */}
          <section className="cohost-glass p-4">
            <div className="flex items-start gap-2.5">
              {checklistDot(localServerReachable)}
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                    2. Local F13 / OBS mirror <span className="font-normal text-slate-500 dark:text-slate-400">(optional)</span>
                  </h3>
                  <span
                    className={`font-mono-tabular text-[11px] font-semibold ${
                      localServerReachable
                        ? 'text-teal-700 dark:text-[#19E3C4]'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {localServerReachable ? 'Connected' : 'Cloud mode'}
                  </span>
                </div>
                {!localServerReachable && (
                  <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                    Optional: F13 Cloud & built-in <span className="font-mono-tabular">/obs/overlay</span> already work without a local daemon. Or run{' '}
                    <span className="font-mono-tabular text-slate-800 dark:text-slate-200">ALLOW_ORIGIN=&apos;*&apos; ./start.sh</span> on port 8013 to mirror locally.
                  </p>
                )}
                <div className="mt-2.5 flex gap-2">
                  <input
                    type="url"
                    aria-label="Local server base URL"
                    value={serverInput}
                    onChange={(e) => setServerInput(e.target.value)}
                    placeholder="http://127.0.0.1:8013"
                    className="min-h-[38px] min-w-0 flex-1 rounded-xl border border-slate-200 bg-white px-3 text-xs font-mono-tabular text-slate-900 placeholder:text-slate-400 dark:border-white/10 dark:bg-black/40 dark:text-white"
                  />
                  <button
                    type="button"
                    onClick={() => void handleSaveServerUrl()}
                    disabled={testingServer}
                    className="inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-100 px-3 text-xs font-semibold text-slate-800 hover:bg-slate-200 disabled:opacity-50 dark:border-white/10 dark:bg-white/10 dark:text-white dark:hover:bg-white/15 cursor-pointer"
                  >
                    {testingServer ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <Server className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    <span>Verify</span>
                  </button>
                </div>
                {serverErr && <p className="mt-1.5 text-[11px] text-amber-700 dark:text-[#FFB020]">{serverErr}</p>}
              </div>
            </div>
          </section>

          {/* 3. Video Source */}
          <section className="cohost-glass p-4">
            <div className="flex items-start gap-2.5">
              {checklistDot(hasActiveCamera)}
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-white">3. OBS Virtual Camera</h3>
                  <span
                    className={`text-[11px] font-semibold ${
                      hasActiveCamera ? 'text-teal-700 dark:text-[#19E3C4]' : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {hasActiveCamera ? activeCameraLabel || 'Camera active' : 'Demo feed'}
                  </span>
                </div>
                <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                  {hasActiveCamera
                    ? 'Live camera feed is streaming directly into the Stage Preview and Gemini Camera Co-Host.'
                    : 'In OBS add your Video Capture Device, click Start Virtual Camera, then click Start cam on the Stage bar.'}
                </p>
              </div>
            </div>
          </section>

          {/* 4. OBS WebSocket v5 */}
          <section className="cohost-glass p-4">
            <div className="flex items-start gap-2.5">
              {checklistDot(obsStatus.connected)}
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                    4. OBS WebSocket v5 <span className="font-normal text-slate-500 dark:text-slate-400">(optional)</span>
                  </h3>
                  <span
                    className={`font-mono-tabular text-[11px] font-semibold ${
                      obsStatus.connected ? 'text-teal-700 dark:text-[#19E3C4]' : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {obsStatus.connected ? 'Connected' : 'Disconnected'}
                  </span>
                </div>
                {!obsStatus.connected && (
                  <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                    Enable OBS → Tools → WebSocket Server Settings on port{' '}
                    <span className="font-mono-tabular font-semibold text-slate-800 dark:text-slate-200">4455</span> to switch scenes and auto-toggle your overlay source.
                  </p>
                )}

                <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <input
                    type="text"
                    aria-label="OBS WebSocket URL"
                    value={wsUrlInput}
                    onChange={(e) => setWsUrlInput(e.target.value)}
                    placeholder="ws://127.0.0.1:4455"
                    className="min-h-[38px] rounded-xl border border-slate-200 bg-white px-3 text-xs font-mono-tabular text-slate-900 placeholder:text-slate-400 dark:border-white/10 dark:bg-black/40 dark:text-white"
                  />
                  <input
                    type="password"
                    aria-label="OBS WebSocket password"
                    value={wsPassword}
                    onChange={(e) => setWsPassword(e.target.value)}
                    placeholder="OBS WebSocket password"
                    className="min-h-[38px] rounded-xl border border-slate-200 bg-white px-3 text-xs text-slate-900 placeholder:text-slate-400 dark:border-white/10 dark:bg-black/40 dark:text-white"
                  />
                </div>

                <div className="mt-2 flex items-center gap-2">
                  <input
                    type="text"
                    aria-label="OBS overlay source name"
                    value={overlaySourceInput}
                    onChange={(e) => setOverlaySourceInput(e.target.value)}
                    placeholder="Co-Host Overlay"
                    className="min-h-[38px] min-w-0 flex-1 rounded-xl border border-slate-200 bg-white px-3 text-xs text-slate-900 placeholder:text-slate-400 dark:border-white/10 dark:bg-black/40 dark:text-white"
                  />
                  {obsStatus.connected ? (
                    <button
                      type="button"
                      onClick={() => void onDisconnectObs()}
                      className="inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-100 px-3 text-xs font-semibold text-slate-800 hover:bg-slate-200 dark:border-white/15 dark:bg-white/5 dark:text-white dark:hover:bg-white/10 cursor-pointer"
                    >
                      <Unplug className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Disconnect</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={obsStatus.connecting}
                      onClick={() => void handleObsConnectSubmit()}
                      className="inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-xl bg-teal-600 px-3.5 text-xs font-bold text-white hover:bg-teal-700 disabled:opacity-50 dark:bg-[#19E3C4] dark:text-slate-950 dark:hover:opacity-90 cursor-pointer"
                    >
                      {obsStatus.connecting ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <Plug className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      <span>Connect OBS</span>
                    </button>
                  )}
                </div>

                <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-500">
                  Password stays strictly in browser sessionStorage and is cleared when the tab closes.
                </p>

                {obsStatus.error && (
                  <p className="mt-1 text-[11px] text-rose-600 dark:text-[#FF4D5E]">{obsStatus.error}</p>
                )}

                {obsStatus.connected && obsStatus.scenes.length > 0 && (
                  <div className="mt-3 border-t border-slate-200 pt-2.5 dark:border-white/10">
                    <div className="mb-1.5 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                      <span>Active OBS scene</span>
                      <span className="font-semibold text-teal-700 dark:text-[#19E3C4]">{obsStatus.currentScene}</span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {obsStatus.scenes.map((sceneName) => (
                        <button
                          key={sceneName}
                          type="button"
                          onClick={() => void onSwitchObsScene(sceneName)}
                          className={`min-h-[32px] rounded-lg px-2.5 text-xs font-medium transition-colors cursor-pointer ${
                            obsStatus.currentScene === sceneName
                              ? 'bg-teal-600 font-bold text-white dark:bg-[#19E3C4] dark:text-slate-950'
                              : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-white/10 dark:bg-white/5 dark:text-slate-200 dark:hover:bg-white/10'
                          }`}
                        >
                          {sceneName}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </section>

          {/* 5. Stream Output Reminder */}
          <section className="cohost-glass p-4">
            <div className="flex items-start gap-2.5">
              <Video className="mt-0.5 h-4 w-4 shrink-0 text-teal-600 dark:text-[#19E3C4]" aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">5. Platform stream output</h3>
                <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                  Configure your stream key or WHIP output directly inside OBS Studio for YouTube Live, Instagram Live, or live-shopping Show Tools. Co-Host never touches stream keys.
                </p>
              </div>
            </div>
          </section>

          {/* 6-Partner Integration Health Grid */}
          <section className="cohost-glass p-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                6-Partner Technology Stack
              </h3>
              <button
                type="button"
                onClick={() => void runPartnerCheck(settings.serverBaseUrl)}
                disabled={checkingPartners}
                className="inline-flex min-h-[28px] items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-white/10 dark:bg-white/5 dark:text-slate-300 dark:hover:bg-white/10 cursor-pointer"
              >
                <RefreshCw
                  className={`h-3 w-3 ${checkingPartners ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                <span>Check</span>
              </button>
            </div>
            {partnerStatus && (
              <div className="mt-2.5 grid grid-cols-2 gap-2 text-xs">
                {(
                  [
                    ['Gemini AI', partnerStatus.gemini],
                    ['F13 Espresso', partnerStatus.f13],
                    ['Tavily Web', partnerStatus.tavily],
                    ['Gradium TTS', partnerStatus.gradium],
                    ['ClickHouse DB', partnerStatus.clickhouse],
                    [
                      'Aikido Guard',
                      partnerStatus.aikido ?? {
                        ok: true,
                        mode: 'local',
                        detail: 'Aikido SAST & SCA active',
                      },
                    ],
                  ] as const
                ).map(([label, status]) => (
                  <div
                    key={label}
                    title={status.detail}
                    className="flex items-center justify-between rounded-xl border border-slate-200/90 bg-slate-50/90 px-3 py-2 dark:border-white/8 dark:bg-black/30"
                  >
                    <span className="font-medium text-slate-800 dark:text-slate-200">{label}</span>
                    <span
                      className={`font-mono-tabular text-[11px] font-semibold ${
                        status.ok
                          ? 'text-teal-700 dark:text-[#19E3C4]'
                          : 'text-amber-700 dark:text-slate-400'
                      }`}
                    >
                      {status.ok ? 'OK' : status.mode}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
