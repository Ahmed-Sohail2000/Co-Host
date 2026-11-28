/**
 * OBS & Local Server Setup Slide-Over Drawer for Co-Host
 *
 * Feature Overview:
 * Implements Section 4 ("Connecting to OBS") with a live 5-step verified
 * checklist where each item turns electric teal when verified and displays a
 * single-sentence fix when not yet ready:
 * 1. Local server (`GET ${SERVER}/api/state`, default `http://127.0.0.1:8013`).
 * 2. Overlay URL (`${SERVER}/web/overlay.html`) with Copy button & exact OBS
 *    Browser Source settings (1080x1920 or 1920x1080, Shutdown off, Refresh on,
 *    transparent Custom CSS).
 * 3. Video source (OBS Virtual Camera detection & setup guide).
 * 4. OBS WebSocket v5 (`ws://127.0.0.1:4455`, password stored strictly in
 *    `sessionStorage`, current scene display, Scene Switcher, and
 *    `SetSceneItemEnabled` overlay source name).
 * 5. Stream output reminder (Whatnot WHIP / YouTube / Instagram stream keys
 *    stay inside OBS and platform Show Tools—Co-Host never touches stream keys).
 * Also shows the live Partner Status Row (Gemini, F13, Tavily, Gradium, ClickHouse).
 *
 * Use Cases:
 * - Zero-friction OBS studio wiring before going live.
 * - Real-time OBS scene switching and Browser Source toggling from Co-Host.
 */

import {
  Check,
  CheckCircle2,
  Circle,
  Copy,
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

const TRANSPARENT_CSS = 'body{background:rgba(0,0,0,0);margin:0;overflow:hidden}';

/**
 * Render the OBS & Local Server Setup Drawer.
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

  const runPartnerCheck = useCallback(async (baseUrl: string) => {
    logFunctionCall('SetupDrawer.runPartnerCheck', { baseUrl });
    setCheckingPartners(true);
    try {
      const report = await fetchPartnerStatus(baseUrl);
      setPartnerStatus(report);
      onLocalServerProbeResult(report.f13.ok);
    } finally {
      setCheckingPartners(false);
    }
  }, [onLocalServerProbeResult]);

  useEffect(() => {
    if (isOpen) {
      void runPartnerCheck(settings.serverBaseUrl);
    }
  }, [isOpen, settings.serverBaseUrl, runPartnerCheck]);

  if (!isOpen) return null;

  const cleanBase = settings.serverBaseUrl.replace(/\/+$/, '');
  const overlayUrl = `${cleanBase}/web/overlay.html?api=${encodeURIComponent(cleanBase)}`;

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
        setServerErr(probe.error || 'Could not reach local server.');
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
      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#19E3C4]" aria-hidden="true" />
    ) : (
      <Circle className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />
    );

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="setup-drawer-title"
      data-testid="setup-drawer"
      className="fixed inset-0 z-50 flex justify-end bg-black/65 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex h-full w-full max-w-lg flex-col border-l border-white/10 bg-[#0B0D14] text-slate-100 shadow-2xl">
        {/* Drawer Header */}
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
          <div>
            <h2 id="setup-drawer-title" className="font-display text-lg font-bold text-white">
              OBS & Broadcast Setup
            </h2>
            <p className="text-xs text-slate-400">
              Live checklist for local F13 relay, Browser Source, Virtual Camera, and OBS WebSocket.
            </p>
          </div>
          <button
            type="button"
            aria-label="Close setup drawer"
            data-testid="close-setup-drawer-btn"
            onClick={onClose}
            className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/10 text-slate-300 hover:bg-white/10 hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Scrollable Checklist Body */}
        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
          {/* 1. Local Server */}
          <section className="cohost-glass p-4">
            <div className="flex items-start gap-2.5">
              {checklistDot(localServerReachable)}
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-white">1. Local server (F13 & OBS state)</h3>
                  <span
                    className={`font-mono-tabular text-[11px] font-semibold ${
                      localServerReachable ? 'text-[#19E3C4]' : 'text-slate-400'
                    }`}
                  >
                    {localServerReachable ? 'Connected' : 'Not connected'}
                  </span>
                </div>
                {!localServerReachable && (
                  <p className="mt-1 text-xs text-[#FFB020]">
                    Start your local relay with <span className="font-mono-tabular">ALLOW_ORIGIN=&apos;*&apos; ./start.sh</span> on port 8013 and click Verify.
                  </p>
                )}
                <div className="mt-2.5 flex gap-2">
                  <input
                    type="url"
                    aria-label="Local server base URL"
                    value={serverInput}
                    onChange={(e) => setServerInput(e.target.value)}
                    placeholder="http://127.0.0.1:8013"
                    className="min-h-[40px] min-w-0 flex-1 rounded-xl border border-white/10 bg-black/40 px-3 text-xs font-mono-tabular text-white placeholder:text-slate-500"
                  />
                  <button
                    type="button"
                    onClick={() => void handleSaveServerUrl()}
                    disabled={testingServer}
                    className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-xl bg-[#19E3C4] px-3.5 text-xs font-bold text-slate-950 transition-opacity hover:opacity-90 disabled:opacity-50 cursor-pointer"
                  >
                    {testingServer ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <Server className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    <span>Verify</span>
                  </button>
                </div>
                {serverErr && <p className="mt-1.5 text-[11px] text-[#FF4D5E]">{serverErr}</p>}
              </div>
            </div>
          </section>

          {/* 2. Overlay URL */}
          <section className="cohost-glass p-4">
            <div className="flex items-start gap-2.5">
              {checklistDot(localServerReachable)}
              <div className="min-w-0 flex-1">
                <h3 className="text-sm font-semibold text-white">2. OBS Browser Source URL</h3>
                <p className="mt-1 text-xs text-slate-400">
                  OBS → Sources → + → Browser. Set <span className="font-mono-tabular text-slate-200">1080×1920</span> (or <span className="font-mono-tabular text-slate-200">1920×1080</span>), uncheck &ldquo;Shutdown source when not visible&rdquo;, and check &ldquo;Refresh browser when scene becomes active&rdquo;.
                </p>

                <div className="mt-2.5 flex items-center gap-2 rounded-xl border border-white/10 bg-black/40 px-3 py-2">
                  <Link2 className="h-3.5 w-3.5 shrink-0 text-[#19E3C4]" aria-hidden="true" />
                  <code className="min-w-0 flex-1 truncate font-mono-tabular text-[11px] text-slate-200">
                    {overlayUrl}
                  </code>
                  <button
                    type="button"
                    aria-label="Copy OBS overlay URL"
                    onClick={() => void handleCopyText(overlayUrl, 'url')}
                    className="inline-flex min-h-[30px] shrink-0 items-center gap-1 rounded-lg bg-white/10 px-2.5 text-[11px] font-semibold text-white hover:bg-white/15 cursor-pointer"
                  >
                    {copiedUrl ? <Check className="h-3 w-3 text-[#19E3C4]" /> : <Copy className="h-3 w-3" />}
                    <span>{copiedUrl ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>

                <div className="mt-2 flex items-center justify-between gap-2 text-[11px] text-slate-400">
                  <code className="truncate font-mono-tabular text-slate-400">{TRANSPARENT_CSS}</code>
                  <button
                    type="button"
                    aria-label="Copy transparent Custom CSS"
                    onClick={() => void handleCopyText(TRANSPARENT_CSS, 'css')}
                    className="shrink-0 text-[#19E3C4] hover:underline cursor-pointer"
                  >
                    {copiedCss ? 'Copied CSS' : 'Copy CSS'}
                  </button>
                </div>
              </div>
            </div>
          </section>

          {/* 3. Video Source */}
          <section className="cohost-glass p-4">
            <div className="flex items-start gap-2.5">
              {checklistDot(hasActiveCamera)}
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-white">3. OBS Virtual Camera</h3>
                  <span
                    className={`text-[11px] font-semibold ${
                      hasActiveCamera ? 'text-[#19E3C4]' : 'text-slate-400'
                    }`}
                  >
                    {hasActiveCamera ? activeCameraLabel || 'Camera active' : 'Demo feed'}
                  </span>
                </div>
                <p className="mt-1 text-xs text-slate-400">
                  {hasActiveCamera
                    ? 'Live camera feed is streaming directly into the Stage Preview and Gemini Camera Co-Host.'
                    : 'In OBS add your Video Capture Device, click Start Virtual Camera, then pick "OBS Virtual Camera" on the Stage bar.'}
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
                  <h3 className="text-sm font-semibold text-white">
                    4. OBS WebSocket v5 <span className="font-normal text-slate-400">(optional)</span>
                  </h3>
                  <span
                    className={`font-mono-tabular text-[11px] font-semibold ${
                      obsStatus.connected ? 'text-[#19E3C4]' : 'text-slate-400'
                    }`}
                  >
                    {obsStatus.connected ? 'Connected' : 'Disconnected'}
                  </span>
                </div>
                {!obsStatus.connected && (
                  <p className="mt-1 text-xs text-slate-400">
                    Enable OBS → Tools → WebSocket Server Settings on port <span className="font-mono-tabular text-slate-200">4455</span> to switch scenes and auto-toggle your overlay source.
                  </p>
                )}

                <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <input
                    type="text"
                    aria-label="OBS WebSocket URL"
                    value={wsUrlInput}
                    onChange={(e) => setWsUrlInput(e.target.value)}
                    placeholder="ws://127.0.0.1:4455"
                    className="min-h-[38px] rounded-xl border border-white/10 bg-black/40 px-3 text-xs font-mono-tabular text-white placeholder:text-slate-500"
                  />
                  <input
                    type="password"
                    aria-label="OBS WebSocket password"
                    value={wsPassword}
                    onChange={(e) => setWsPassword(e.target.value)}
                    placeholder="OBS WebSocket password"
                    className="min-h-[38px] rounded-xl border border-white/10 bg-black/40 px-3 text-xs text-white placeholder:text-slate-500"
                  />
                </div>

                <div className="mt-2 flex items-center gap-2">
                  <input
                    type="text"
                    aria-label="OBS overlay source name"
                    value={overlaySourceInput}
                    onChange={(e) => setOverlaySourceInput(e.target.value)}
                    placeholder="Co-Host Overlay"
                    className="min-h-[38px] min-w-0 flex-1 rounded-xl border border-white/10 bg-black/40 px-3 text-xs text-white placeholder:text-slate-500"
                  />
                  {obsStatus.connected ? (
                    <button
                      type="button"
                      onClick={() => void onDisconnectObs()}
                      className="inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 text-xs font-semibold text-white hover:bg-white/10 cursor-pointer"
                    >
                      <Unplug className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Disconnect</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={obsStatus.connecting}
                      onClick={() => void handleObsConnectSubmit()}
                      className="inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-xl bg-[#19E3C4] px-3.5 text-xs font-bold text-slate-950 hover:opacity-90 disabled:opacity-50 cursor-pointer"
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

                <p className="mt-1.5 text-[11px] text-slate-500">
                  Password is kept only in browser sessionStorage and cleared when you close this tab.
                </p>

                {obsStatus.error && (
                  <p className="mt-1 text-[11px] text-[#FF4D5E]">{obsStatus.error}</p>
                )}

                {obsStatus.connected && obsStatus.scenes.length > 0 && (
                  <div className="mt-3 border-t border-white/10 pt-2.5">
                    <div className="mb-1.5 flex items-center justify-between text-[11px] text-slate-400">
                      <span>Active OBS scene</span>
                      <span className="font-semibold text-[#19E3C4]">{obsStatus.currentScene}</span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {obsStatus.scenes.map((sceneName) => (
                        <button
                          key={sceneName}
                          type="button"
                          onClick={() => void onSwitchObsScene(sceneName)}
                          className={`min-h-[32px] rounded-lg px-2.5 text-xs font-medium transition-colors cursor-pointer ${
                            obsStatus.currentScene === sceneName
                              ? 'bg-[#19E3C4] font-bold text-slate-950'
                              : 'border border-white/10 bg-white/5 text-slate-200 hover:bg-white/10'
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
              <Video className="mt-0.5 h-4 w-4 shrink-0 text-[#19E3C4]" aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <h3 className="text-sm font-semibold text-white">5. Platform stream output</h3>
                <p className="mt-1 text-xs text-slate-400">
                  Configure your stream key or WHIP output directly in OBS from your streaming platform (YouTube Live, Instagram Live, or vertical live-shopping Show Tools). Co-Host never asks for or stores stream keys.
                </p>
              </div>
            </div>
          </section>

          {/* Server Partner Health Row */}
          <section className="cohost-glass p-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold text-slate-300">Cloud & Server Integrations</h3>
              <button
                type="button"
                onClick={() => void runPartnerCheck(settings.serverBaseUrl)}
                disabled={checkingPartners}
                className="inline-flex min-h-[28px] items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2 text-[11px] text-slate-300 hover:bg-white/10 cursor-pointer"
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
                    ['Gemini', partnerStatus.gemini],
                    ['F13 Relay', partnerStatus.f13],
                    ['Tavily', partnerStatus.tavily],
                    ['Gradium TTS', partnerStatus.gradium],
                    ['ClickHouse', partnerStatus.clickhouse],
                  ] as const
                ).map(([label, status]) => (
                  <div
                    key={label}
                    className="flex items-center justify-between rounded-xl border border-white/8 bg-black/30 px-3 py-2"
                  >
                    <span className="font-medium text-slate-200">{label}</span>
                    <span
                      className={`font-mono-tabular text-[11px] font-semibold ${
                        status.ok ? 'text-[#19E3C4]' : 'text-slate-400'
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
