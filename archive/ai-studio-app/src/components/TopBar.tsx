/**
 * Full-Width Broadcast Top Bar for Co-Host Studio (`src/components/TopBar.tsx`)
 *
 * Feature Overview:
 * Single 56 px full-width studio top bar consolidating brand identity, accurate
 * live broadcast status, OBS WebSocket popover, Auto Co-Host level, theme toggle,
 * keyboard shortcuts (`?`), and Seller Account settings:
 * - Left: Co-Host logo mark + `"Co-Host Studio"` wordmark.
 * - Center:
 *   - `LIVE` toggle pill: `Standby` (grey, timer paused) ↔ `LIVE` (red pulse, timer running).
 *   - `"Stream duration"` mono timer in `hh:mm:ss`.
 *   - `"Live viewers"` with up/down trend arrow (`Demo` simulated, `YouTube` real
 *     concurrent viewers, or `"–"` when neither is active).
 *   - OBS status pill opening an inline **OBS Popover** (`Connect OBS` with host,
 *     port `4455`, password, connection state, scene switcher, and Browser Source
 *     URL with one-click Copy). Shows green dot `"OBS connected · <scene>"` when live.
 * - Right: `Off / Assist / Auto` segmented control, Dark/Light toggle, `?` hotkeys, Account.
 *
 * Live Show Use Cases:
 * - Starting/pausing the live stream clock and verifying viewer trend at a glance.
 * - Connecting OBS WebSocket (`ws://host:4455`) and copying the Browser Source URL
 *   directly from the top bar without leaving the stage.
 *
 * Inputs / Outputs:
 * - Receives live status, elapsed seconds, viewer count & trend, chat source mode,
 *   OBS WebSocket status & URLs, Auto level, theme, and action callbacks.
 *
 * Partners Used:
 * - OBS Studio (WebSocket v5 + Browser Source relay), Gemini (Auto Co-Host mode).
 */

import {
  ArrowDownRight,
  ArrowUpRight,
  Check,
  CheckCircle2,
  Copy,
  Keyboard,
  Loader2,
  LogOut,
  Moon,
  Radio,
  Settings,
  Sun,
  UserCircle2,
  Users,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { APP_CONFIG } from '../config';
import { logFunctionCall } from '../logger';
import { formatStreamDuration } from '../services/partDetachLogic';
import type { AutoCohostLevel, ChatSourceMode, ObsWebSocketStatus } from '../types/cohost';
import { CoHostLogo } from './CoHostLogo';

interface TopBarProps {
  isBroadcastLive: boolean;
  viewerCount: number | null;
  viewerTrend: 'up' | 'down' | 'flat';
  chatSourceMode: ChatSourceMode;
  elapsedSec: number;
  obsWsStatus: ObsWebSocketStatus;
  obsWsUrl: string;
  obsBrowserSourceUrl: string;
  autoLevel: AutoCohostLevel;
  theme: 'light' | 'dark';
  onToggleBroadcastLive: () => void;
  onConnectObsWs: (wsUrl: string, password: string, overlaySourceName: string) => void;
  onDisconnectObsWs: () => void;
  onSwitchObsScene: (sceneName: string) => void;
  onCopyObsUrl: () => void;
  onOpenSetup: () => void;
  onChangeAutoLevel: (level: AutoCohostLevel) => void;
  onToggleTheme: () => void;
  onOpenHotkeys: () => void;
  onGoHome: () => void;
}

interface SellerAccountProfile {
  signedIn: boolean;
  handle: string;
  email: string;
  channel: 'whatnot' | 'instagram' | 'youtube';
}

const ACCOUNT_STORAGE_KEY = 'cohost.seller.account.v1';

/**
 * Parse a `ws://host:port` string into separate host and port fields for the OBS popover.
 *
 * @param wsUrl - Stored WebSocket URL string.
 * @returns `{ host, port }` tuple.
 */
function parseObsHostPort(wsUrl: string): { host: string; port: string } {
  try {
    const normalized = wsUrl.includes('://') ? wsUrl : `ws://${wsUrl}`;
    const parsed = new URL(normalized);
    return {
      host: parsed.hostname || '127.0.0.1',
      port: parsed.port || '4455',
    };
  } catch {
    return { host: '127.0.0.1', port: '4455' };
  }
}

/**
 * Load persisted seller account settings from `localStorage`.
 *
 * @returns Normalized `SellerAccountProfile`.
 */
function loadAccountProfile(): SellerAccountProfile {
  try {
    const raw = window.localStorage.getItem(ACCOUNT_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<SellerAccountProfile>;
      return {
        signedIn: Boolean(parsed.signedIn),
        handle:
          typeof parsed.handle === 'string' && parsed.handle.trim()
            ? parsed.handle.trim()
            : '@studio_host',
        email: typeof parsed.email === 'string' ? parsed.email : '',
        channel:
          parsed.channel === 'instagram' || parsed.channel === 'youtube'
            ? parsed.channel
            : 'whatnot',
      };
    }
  } catch {
    // Fallback to default guest state.
  }
  return { signedIn: false, handle: '@studio_host', email: '', channel: 'whatnot' };
}

/**
 * Render the 56 px full-width Co-Host Studio Top Bar with accurate live status
 * and an inline OBS WebSocket + Browser Source popover.
 *
 * @param props - Live broadcast telemetry, OBS status/controls, Auto mode, theme, and callbacks.
 * @returns Full-width `<header>` element.
 */
export function TopBar({
  isBroadcastLive,
  viewerCount,
  viewerTrend,
  chatSourceMode,
  elapsedSec,
  obsWsStatus,
  obsWsUrl,
  obsBrowserSourceUrl,
  autoLevel,
  theme,
  onToggleBroadcastLive,
  onConnectObsWs,
  onDisconnectObsWs,
  onSwitchObsScene,
  onCopyObsUrl,
  onOpenSetup,
  onChangeAutoLevel,
  onToggleTheme,
  onOpenHotkeys,
  onGoHome,
}: TopBarProps) {
  const [account, setAccount] = useState<SellerAccountProfile>(() => loadAccountProfile());
  const [menuOpen, setMenuOpen] = useState(false);
  const [obsPopoverOpen, setObsPopoverOpen] = useState(false);
  const [copiedObs, setCopiedObs] = useState(false);

  const initialObs = parseObsHostPort(obsWsUrl || APP_CONFIG.obsWebSocket.defaultUrl);
  const [obsHost, setObsHost] = useState(initialObs.host);
  const [obsPort, setObsPort] = useState(initialObs.port);
  const [obsPassword, setObsPassword] = useState(() => {
    try {
      return window.sessionStorage.getItem(APP_CONFIG.storageKeys.obsPasswordSession) || '';
    } catch {
      return '';
    }
  });

  const [handleInput, setHandleInput] = useState(account.handle);
  const [emailInput, setEmailInput] = useState(account.email);
  const [channelInput, setChannelInput] = useState<SellerAccountProfile['channel']>(account.channel);

  const menuRef = useRef<HTMLDivElement | null>(null);
  const obsRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    try {
      window.localStorage.setItem(ACCOUNT_STORAGE_KEY, JSON.stringify(account));
    } catch {
      // Ignore storage quota errors.
    }
  }, [account]);

  useEffect(() => {
    if (!menuOpen && !obsPopoverOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (menuOpen && menuRef.current && !menuRef.current.contains(target)) {
        setMenuOpen(false);
      }
      if (obsPopoverOpen && obsRef.current && !obsRef.current.contains(target)) {
        setObsPopoverOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [menuOpen, obsPopoverOpen]);

  const handleSaveAccount = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = handleInput.trim().replace(/^@?/, '@') || '@studio_host';
    logFunctionCall('TopBar.saveAccount', { channel: channelInput });
    setAccount({
      signedIn: true,
      handle: cleaned,
      email: emailInput.trim(),
      channel: channelInput,
    });
    setMenuOpen(false);
  };

  const handleObsConnectSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanHost = obsHost.trim() || '127.0.0.1';
    const cleanPort = obsPort.trim() || '4455';
    const fullUrl = `ws://${cleanHost}:${cleanPort}`;
    logFunctionCall('TopBar.connectObsWs', { host: cleanHost, port: cleanPort });
    onConnectObsWs(fullUrl, obsPassword, obsWsStatus.overlaySourceName || APP_CONFIG.obsWebSocket.defaultOverlaySourceName);
  };

  const handleCopyObs = () => {
    onCopyObsUrl();
    setCopiedObs(true);
    window.setTimeout(() => setCopiedObs(false), 1800);
  };

  const showViewersValue =
    viewerCount !== null && (chatSourceMode === 'demo' || chatSourceMode === 'youtube')
      ? String(viewerCount)
      : '–';

  return (
    <header
      data-testid="studio-topbar"
      className="fixed inset-x-0 top-0 z-50 flex h-[56px] items-center justify-between gap-3 border-b border-[#E4E7EC] bg-white px-3 sm:px-4 dark:border-[#232836] dark:bg-[#12151C]"
    >
      {/* Left: Co-Host Logo + Wordmark */}
      <button
        type="button"
        onClick={onGoHome}
        className="flex shrink-0 items-center gap-2 text-left whitespace-nowrap cursor-pointer"
        aria-label="Co-Host Studio home"
      >
        <CoHostLogo size={30} />
        <span className="font-display text-[17px] font-bold tracking-[-0.02em] text-[#0F1218] dark:text-[#E8EAF0]">
          Co-Host Studio
        </span>
      </button>

      {/* Center: Accurate Live Status Cluster (LIVE/Standby, Stream duration, Live viewers, OBS Popover) */}
      <div className="hidden items-center gap-2 md:flex">
        <button
          type="button"
          data-testid="topbar-live-btn"
          aria-pressed={isBroadcastLive}
          title={isBroadcastLive ? 'Click to switch to Standby (pauses timer)' : 'Click to go LIVE (starts timer)'}
          onClick={onToggleBroadcastLive}
          className={`inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[12px] font-semibold whitespace-nowrap cursor-pointer ${
            isBroadcastLive
              ? 'bg-[#EF4444] text-white hover:bg-[#DC2626]'
              : 'border border-[#E4E7EC] bg-[#F6F7F9] text-[#5B6474] hover:text-[#0F1218] dark:border-[#232836] dark:bg-[#181C25] dark:text-[#8A91A3] dark:hover:text-[#E8EAF0]'
          }`}
        >
          <span
            className={`h-2 w-2 rounded-full ${
              isBroadcastLive ? 'animate-pulse bg-white' : 'bg-[#8A91A3]'
            }`}
            aria-hidden="true"
          />
          <span>{isBroadcastLive ? 'LIVE' : 'Standby'}</span>
        </button>

        {/* Stream Duration (hh:mm:ss) + Live Viewers with Trend Arrow */}
        <div className="flex h-8 items-center gap-2.5 rounded-full border border-[#E4E7EC] bg-[#F6F7F9] px-3 text-[12px] text-[#0F1218] dark:border-[#232836] dark:bg-[#181C25] dark:text-[#E8EAF0]">
          <span
            data-testid="topbar-live-timer"
            aria-label="Stream duration"
            title="Stream duration"
            className="inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <span className="hidden text-[10px] font-medium text-[#5B6474] xl:inline dark:text-[#8A91A3]">
              Stream duration
            </span>
            <span className="font-mono-tabular font-semibold">
              {formatStreamDuration(elapsedSec)}
            </span>
          </span>

          <span className="h-3.5 w-px bg-[#E4E7EC] dark:bg-[#232836]" aria-hidden="true" />

          <span
            data-testid="topbar-viewer-count"
            aria-label="Live viewers"
            title={
              chatSourceMode === 'demo'
                ? 'Live viewers (simulated in Demo mode)'
                : chatSourceMode === 'youtube'
                  ? 'Live viewers (YouTube Live concurrent viewers)'
                  : 'Live viewers (connect Demo or YouTube chat)'
            }
            className="inline-flex items-center gap-1 whitespace-nowrap"
          >
            <Users className="h-3.5 w-3.5 text-[#14B8A6]" strokeWidth={1.75} aria-hidden="true" />
            <span className="hidden text-[10px] font-medium text-[#5B6474] xl:inline dark:text-[#8A91A3]">
              Live viewers
            </span>
            <span className="font-mono-tabular font-semibold">{showViewersValue}</span>
            {showViewersValue !== '–' && viewerTrend === 'up' && (
              <ArrowUpRight className="h-3.5 w-3.5 text-[#14B8A6]" strokeWidth={2} aria-label="Trending up" />
            )}
            {showViewersValue !== '–' && viewerTrend === 'down' && (
              <ArrowDownRight className="h-3.5 w-3.5 text-[#EF4444]" strokeWidth={2} aria-label="Trending down" />
            )}
          </span>
        </div>

        {/* OBS Status Pill + Inline OBS Popover */}
        <div ref={obsRef} className="relative">
          <button
            type="button"
            data-testid="topbar-obs-status"
            aria-expanded={obsPopoverOpen}
            aria-haspopup="dialog"
            onClick={() => setObsPopoverOpen((v) => !v)}
            title="Connect OBS WebSocket & copy Browser Source URL"
            className={`hidden h-8 items-center gap-1.5 rounded-full border px-3 text-[12px] font-medium whitespace-nowrap lg:inline-flex cursor-pointer ${
              obsWsStatus.connected
                ? 'border-[#14B8A6]/45 bg-[#14B8A6]/12 text-[#0F1218] dark:text-[#E8EAF0]'
                : 'border-[#E4E7EC] bg-[#F6F7F9] text-[#5B6474] hover:border-[#14B8A6] hover:text-[#0F1218] dark:border-[#232836] dark:bg-[#181C25] dark:text-[#8A91A3] dark:hover:border-[#14B8A6] dark:hover:text-[#E8EAF0]'
            }`}
          >
            <span
              className={`h-2 w-2 rounded-full ${
                obsWsStatus.connected ? 'bg-[#10B981]' : 'bg-[#8A91A3]/60'
              }`}
              aria-hidden="true"
            />
            <span className="max-w-[190px] truncate">
              {obsWsStatus.connected
                ? `OBS connected${obsWsStatus.currentScene ? ` · ${obsWsStatus.currentScene}` : ''}`
                : 'OBS not connected'}
            </span>
          </button>

          {obsPopoverOpen && (
            <div
              role="dialog"
              aria-label="Connect OBS"
              data-testid="obs-connect-popover"
              className="cohost-panel-enter absolute top-10 left-1/2 z-50 w-[330px] -translate-x-1/2 rounded-[14px] border border-[#E4E7EC] bg-white p-4 shadow-xl dark:border-[#232836] dark:bg-[#181C25]"
            >
              <div className="flex items-center justify-between gap-2 border-b border-[#E4E7EC] pb-2.5 dark:border-[#232836]">
                <div className="flex items-center gap-2">
                  <Radio className="h-4 w-4 text-[#14B8A6]" strokeWidth={1.75} aria-hidden="true" />
                  <h2 className="font-display text-[14px] font-bold text-[#0F1218] dark:text-[#E8EAF0]">
                    Connect OBS
                  </h2>
                </div>
                <button
                  type="button"
                  aria-label="Close OBS popover"
                  onClick={() => setObsPopoverOpen(false)}
                  className="flex h-7 w-7 items-center justify-center rounded-[8px] text-[#5B6474] hover:bg-[#F6F7F9] dark:text-[#8A91A3] dark:hover:bg-[#12151C] cursor-pointer"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>

              {/* Connection Status Banner */}
              <div className="mt-3 flex items-center justify-between rounded-[10px] border border-[#E4E7EC] bg-[#F6F7F9] px-3 py-2 text-[12px] dark:border-[#232836] dark:bg-[#0B0D12]">
                <span className="inline-flex items-center gap-1.5 font-medium text-[#0F1218] dark:text-[#E8EAF0]">
                  <span
                    className={`h-2 w-2 rounded-full ${
                      obsWsStatus.connected ? 'bg-[#10B981]' : 'bg-[#8A91A3]'
                    }`}
                  />
                  {obsWsStatus.connected
                    ? `Connected · ${obsWsStatus.currentScene || 'Active'}`
                    : 'Not connected'}
                </span>
                {obsWsStatus.connected && (
                  <button
                    type="button"
                    onClick={onDisconnectObsWs}
                    className="text-[11px] font-semibold text-[#EF4444] hover:underline cursor-pointer"
                  >
                    Disconnect
                  </button>
                )}
              </div>

              {obsWsStatus.error && (
                <p className="mt-2 text-[11px] text-[#EF4444]">{obsWsStatus.error}</p>
              )}

              {/* Scene switcher if connected */}
              {obsWsStatus.connected && obsWsStatus.scenes.length > 0 && (
                <div className="mt-3">
                  <label
                    htmlFor="obs-popover-scene"
                    className="block text-[11px] font-medium text-[#5B6474] dark:text-[#8A91A3]"
                  >
                    Active OBS scene
                  </label>
                  <select
                    id="obs-popover-scene"
                    value={obsWsStatus.currentScene || ''}
                    onChange={(e) => onSwitchObsScene(e.target.value)}
                    className="mt-1 h-8 w-full rounded-[8px] border border-[#E4E7EC] bg-[#F6F7F9] px-2.5 text-[12px] text-[#0F1218] dark:border-[#232836] dark:bg-[#0B0D12] dark:text-[#E8EAF0]"
                  >
                    {obsWsStatus.scenes.map((sc) => (
                      <option key={sc} value={sc}>
                        {sc}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {/* WebSocket Host, Port, Password */}
              <form onSubmit={handleObsConnectSubmit} className="mt-3 space-y-2.5">
                <div className="grid grid-cols-[1fr_84px] gap-2">
                  <div>
                    <label
                      htmlFor="obs-ws-host"
                      className="block text-[11px] font-medium text-[#5B6474] dark:text-[#8A91A3]"
                    >
                      WebSocket host
                    </label>
                    <input
                      id="obs-ws-host"
                      type="text"
                      value={obsHost}
                      onChange={(e) => setObsHost(e.target.value)}
                      placeholder="127.0.0.1"
                      className="mt-1 h-8 w-full rounded-[8px] border border-[#E4E7EC] bg-[#F6F7F9] px-2.5 font-mono-tabular text-[12px] text-[#0F1218] dark:border-[#232836] dark:bg-[#0B0D12] dark:text-[#E8EAF0]"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="obs-ws-port"
                      className="block text-[11px] font-medium text-[#5B6474] dark:text-[#8A91A3]"
                    >
                      Port
                    </label>
                    <input
                      id="obs-ws-port"
                      type="text"
                      value={obsPort}
                      onChange={(e) => setObsPort(e.target.value)}
                      placeholder="4455"
                      className="mt-1 h-8 w-full rounded-[8px] border border-[#E4E7EC] bg-[#F6F7F9] px-2.5 font-mono-tabular text-[12px] text-[#0F1218] dark:border-[#232836] dark:bg-[#0B0D12] dark:text-[#E8EAF0]"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="obs-ws-pass"
                    className="block text-[11px] font-medium text-[#5B6474] dark:text-[#8A91A3]"
                  >
                    Password (session only)
                  </label>
                  <input
                    id="obs-ws-pass"
                    type="password"
                    value={obsPassword}
                    onChange={(e) => setObsPassword(e.target.value)}
                    placeholder="OBS WebSocket password"
                    className="mt-1 h-8 w-full rounded-[8px] border border-[#E4E7EC] bg-[#F6F7F9] px-2.5 text-[12px] text-[#0F1218] dark:border-[#232836] dark:bg-[#0B0D12] dark:text-[#E8EAF0]"
                  />
                </div>

                <button
                  type="submit"
                  disabled={obsWsStatus.connecting}
                  data-testid="obs-popover-connect-btn"
                  className="inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-[8px] bg-[#14B8A6] px-3 text-[12px] font-semibold text-[#0B0D12] hover:bg-[#0D9488] disabled:opacity-50 cursor-pointer"
                >
                  {obsWsStatus.connecting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  <span>{obsWsStatus.connected ? 'Reconnect OBS' : 'Connect OBS'}</span>
                </button>
              </form>

              {/* Browser Source URL + Copy */}
              <div className="mt-3.5 border-t border-[#E4E7EC] pt-3 dark:border-[#232836]">
                <span className="block text-[11px] font-medium text-[#5B6474] dark:text-[#8A91A3]">
                  OBS Browser Source URL
                </span>
                <div className="mt-1 flex items-center gap-1.5">
                  <input
                    type="text"
                    readOnly
                    aria-label="OBS Browser Source URL"
                    value={obsBrowserSourceUrl}
                    className="h-8 min-w-0 flex-1 rounded-[8px] border border-[#E4E7EC] bg-[#F6F7F9] px-2 font-mono-tabular text-[11px] text-[#0F1218] dark:border-[#232836] dark:bg-[#0B0D12] dark:text-[#E8EAF0]"
                  />
                  <button
                    type="button"
                    data-testid="obs-popover-copy-url-btn"
                    onClick={handleCopyObs}
                    className="inline-flex h-8 shrink-0 items-center gap-1 rounded-[8px] border border-[#E4E7EC] bg-white px-2.5 text-[11px] font-semibold text-[#0F1218] hover:border-[#14B8A6] dark:border-[#232836] dark:bg-[#12151C] dark:text-[#E8EAF0] cursor-pointer"
                  >
                    {copiedObs ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-[#14B8A6]" aria-hidden="true" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5 text-[#14B8A6]" aria-hidden="true" />
                        <span>Copy</span>
                      </>
                    )}
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setObsPopoverOpen(false);
                    onOpenSetup();
                  }}
                  className="mt-2.5 inline-flex items-center gap-1 text-[11px] font-medium text-[#14B8A6] hover:underline cursor-pointer"
                >
                  <Settings className="h-3 w-3" aria-hidden="true" />
                  <span>Open full Setup drawer</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Right: Auto Co-Host Segmented Control, Theme Toggle, Hotkeys (?), Account */}
      <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
        <div
          role="group"
          aria-label="Auto Co-Host mode"
          className="hidden items-center rounded-[10px] border border-[#E4E7EC] bg-[#F6F7F9] p-0.5 text-[12px] sm:flex dark:border-[#232836] dark:bg-[#0B0D12]"
        >
          {(['off', 'assist', 'auto'] as const).map((lvl) => {
            const active = autoLevel === lvl;
            return (
              <button
                key={lvl}
                type="button"
                data-testid={`auto-level-${lvl}`}
                aria-pressed={active}
                title={
                  lvl === 'off'
                    ? 'Manual: nothing airs until you click Show'
                    : lvl === 'assist'
                      ? 'Assist: Gemini drafts; press Show or Enter'
                      : 'Auto: high-confidence safe answers air after 3s'
                }
                onClick={() => {
                  logFunctionCall('TopBar.setAutoLevel', { level: lvl });
                  onChangeAutoLevel(lvl);
                }}
                className={`h-7 rounded-[8px] px-2.5 font-medium capitalize whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-[#14B8A6] font-semibold text-[#0B0D12]'
                    : 'text-[#5B6474] hover:text-[#0F1218] dark:text-[#8A91A3] dark:hover:text-[#E8EAF0]'
                }`}
              >
                {lvl}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          data-testid="theme-toggle-btn"
          aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
          title={theme === 'dark' ? 'Light theme' : 'Dark theme'}
          onClick={() => {
            logFunctionCall('TopBar.toggleTheme', { current: theme });
            onToggleTheme();
          }}
          className="inline-flex h-9 w-9 items-center justify-center rounded-[10px] border border-[#E4E7EC] bg-[#F6F7F9] text-[#5B6474] hover:border-[#14B8A6] hover:text-[#0F1218] dark:border-[#232836] dark:bg-[#181C25] dark:text-[#8A91A3] dark:hover:border-[#14B8A6] dark:hover:text-[#E8EAF0] cursor-pointer"
        >
          {theme === 'dark' ? (
            <Sun className="h-[18px] w-[18px] text-[#F5B544]" strokeWidth={1.75} aria-hidden="true" />
          ) : (
            <Moon className="h-[18px] w-[18px]" strokeWidth={1.75} aria-hidden="true" />
          )}
        </button>

        <button
          type="button"
          data-testid="open-hotkeys-btn"
          aria-label="Keyboard shortcuts (?)"
          title="Keyboard shortcuts (?)"
          onClick={onOpenHotkeys}
          className="hidden h-9 items-center gap-1 rounded-[10px] border border-[#E4E7EC] bg-[#F6F7F9] px-2.5 text-[#5B6474] hover:border-[#14B8A6] hover:text-[#0F1218] sm:inline-flex dark:border-[#232836] dark:bg-[#181C25] dark:text-[#8A91A3] dark:hover:border-[#14B8A6] dark:hover:text-[#E8EAF0] cursor-pointer"
        >
          <Keyboard className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
          <span className="cohost-kbd">?</span>
        </button>

        {/* Account Button + Popover */}
        <div ref={menuRef} className="relative">
          <button
            type="button"
            data-testid="account-hero-btn"
            aria-expanded={menuOpen}
            aria-haspopup="dialog"
            title="Seller account settings"
            onClick={() => setMenuOpen((v) => !v)}
            className={`inline-flex h-9 items-center gap-1.5 rounded-[10px] border px-2.5 text-[13px] font-medium whitespace-nowrap cursor-pointer ${
              account.signedIn
                ? 'border-[#14B8A6]/50 bg-[#14B8A6]/12 text-[#0F1218] dark:text-[#E8EAF0]'
                : 'border-[#E4E7EC] bg-[#F6F7F9] text-[#0F1218] hover:border-[#14B8A6] dark:border-[#232836] dark:bg-[#181C25] dark:text-[#E8EAF0]'
            }`}
          >
            <UserCircle2
              className="h-[18px] w-[18px] text-[#14B8A6]"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <span className="hidden sm:inline">
              {account.signedIn ? account.handle : 'Account'}
            </span>
          </button>

          {menuOpen && (
            <div
              role="dialog"
              aria-label="Seller account settings"
              data-testid="account-settings-popover"
              className="cohost-panel-enter absolute top-11 right-0 z-50 w-[300px] rounded-[14px] border border-[#E4E7EC] bg-white p-5 shadow-lg dark:border-[#232836] dark:bg-[#181C25]"
            >
              <div className="flex items-center justify-between gap-2 border-b border-[#E4E7EC] pb-3 dark:border-[#232836]">
                <div>
                  <h2 className="font-display text-[15px] font-bold text-[#0F1218] dark:text-[#E8EAF0]">
                    Seller Account
                  </h2>
                  <p className="text-[12px] text-[#5B6474] dark:text-[#8A91A3]">
                    Sync your seller handle &amp; stream channel
                  </p>
                </div>
                <button
                  type="button"
                  aria-label="Close account popover"
                  onClick={() => setMenuOpen(false)}
                  className="flex h-7 w-7 items-center justify-center rounded-[8px] text-[#5B6474] hover:bg-[#F6F7F9] dark:text-[#8A91A3] dark:hover:bg-[#12151C] cursor-pointer"
                >
                  <X className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                </button>
              </div>

              <form onSubmit={handleSaveAccount} className="mt-4 space-y-3">
                <div>
                  <label
                    htmlFor="topbar-seller-handle"
                    className="block text-[12px] font-medium text-[#5B6474] dark:text-[#8A91A3]"
                  >
                    Seller handle
                  </label>
                  <input
                    id="topbar-seller-handle"
                    type="text"
                    value={handleInput}
                    onChange={(e) => setHandleInput(e.target.value)}
                    placeholder="@studio_host"
                    className="mt-1 h-9 w-full rounded-[10px] border border-[#E4E7EC] bg-[#F6F7F9] px-3 text-[13px] text-[#0F1218] dark:border-[#232836] dark:bg-[#0B0D12] dark:text-[#E8EAF0]"
                  />
                </div>

                <div>
                  <label
                    htmlFor="topbar-seller-email"
                    className="block text-[12px] font-medium text-[#5B6474] dark:text-[#8A91A3]"
                  >
                    Studio email
                  </label>
                  <input
                    id="topbar-seller-email"
                    type="email"
                    value={emailInput}
                    onChange={(e) => setEmailInput(e.target.value)}
                    placeholder="host@cohost.studio"
                    className="mt-1 h-9 w-full rounded-[10px] border border-[#E4E7EC] bg-[#F6F7F9] px-3 text-[13px] text-[#0F1218] dark:border-[#232836] dark:bg-[#0B0D12] dark:text-[#E8EAF0]"
                  />
                </div>

                <div>
                  <span className="block text-[12px] font-medium text-[#5B6474] dark:text-[#8A91A3]">
                    Primary channel
                  </span>
                  <div className="mt-1 grid grid-cols-3 gap-1.5">
                    {(['whatnot', 'instagram', 'youtube'] as const).map((ch) => (
                      <button
                        key={ch}
                        type="button"
                        onClick={() => setChannelInput(ch)}
                        className={`h-8 rounded-[10px] border text-[12px] font-medium capitalize cursor-pointer ${
                          channelInput === ch
                            ? 'border-[#14B8A6] bg-[#14B8A6]/15 text-[#0F1218] dark:text-[#E8EAF0]'
                            : 'border-[#E4E7EC] bg-[#F6F7F9] text-[#5B6474] dark:border-[#232836] dark:bg-[#0B0D12] dark:text-[#8A91A3]'
                        }`}
                      >
                        {ch}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="submit"
                    data-testid="account-save-btn"
                    className="inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-[10px] bg-[#14B8A6] px-3 text-[13px] font-semibold text-[#0B0D12] hover:bg-[#0D9488] cursor-pointer"
                  >
                    <CheckCircle2 className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                    <span>{account.signedIn ? 'Update' : 'Sign in'}</span>
                  </button>
                  {account.signedIn && (
                    <button
                      type="button"
                      onClick={() => {
                        setAccount((prev) => ({ ...prev, signedIn: false }));
                        setMenuOpen(false);
                      }}
                      className="inline-flex h-9 items-center gap-1 rounded-[10px] border border-[#E4E7EC] px-2.5 text-[12px] font-medium text-[#5B6474] hover:text-[#EF4444] dark:border-[#232836] dark:text-[#8A91A3] cursor-pointer"
                    >
                      <LogOut className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                      <span>Out</span>
                    </button>
                  )}
                </div>
              </form>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
