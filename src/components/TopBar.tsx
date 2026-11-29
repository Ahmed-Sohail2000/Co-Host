/**
 * Full-Width Broadcast Top Bar for Co-Host Studio (`src/components/TopBar.tsx`)
 *
 * Feature Overview:
 * Single clean 56 px full-width studio top bar consolidating brand identity,
 * live broadcast status, Auto Co-Host level, theme switch, shortcuts, and account
 * sign-in popover — eliminating duplicate stage headers:
 * - Left: Co-Host logo mark + `"Co-Host Studio"` wordmark in Space Grotesk.
 * - Center: LIVE pill with pulsing `#EF4444` dot, viewer count in mono, running
 *   stream timer in mono, and OBS connection status dot (`OBS connected` / `OBS not connected`).
 * - Right: `Off / Assist / Auto` segmented control for Auto Co-Host, Dark/Light
 *   theme toggle, Keyboard Shortcuts (`?`) button, and Seller Account popover.
 *
 * Live Show Use Cases:
 * - Monitoring live broadcast time, audience count, and OBS connection at a glance.
 * - Switching Auto Co-Host autonomy (`Off / Assist / Auto`) without leaving the video.
 *
 * Inputs / Outputs:
 * - Receives live status, OBS connection state, Auto level, theme, and callbacks.
 *
 * Partners Used:
 * - OBS Studio (status pill opens Setup drawer), Gemini (Auto Co-Host switch).
 */

import {
  CheckCircle2,
  Keyboard,
  LogOut,
  Moon,
  Sun,
  UserCircle2,
  Users,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { logFunctionCall } from '../logger';
import type { AutoCohostLevel } from '../types/cohost';
import { CoHostLogo } from './CoHostLogo';

interface TopBarProps {
  isBroadcastLive: boolean;
  viewerCount: number;
  elapsedSec: number;
  obsConnected: boolean;
  autoLevel: AutoCohostLevel;
  theme: 'light' | 'dark';
  onToggleBroadcastLive: () => void;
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
 * Format elapsed live broadcast seconds as `MM:SS`.
 *
 * @param sec - Elapsed broadcast duration in seconds.
 * @returns Zero-padded `MM:SS` string.
 */
function formatStreamTimer(sec: number): string {
  const m = Math.floor(sec / 60)
    .toString()
    .padStart(2, '0');
  const s = (sec % 60).toString().padStart(2, '0');
  return `${m}:${s}`;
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
        handle: typeof parsed.handle === 'string' && parsed.handle.trim() ? parsed.handle.trim() : '@studio_host',
        email: typeof parsed.email === 'string' ? parsed.email : '',
        channel:
          parsed.channel === 'instagram' || parsed.channel === 'youtube' ? parsed.channel : 'whatnot',
      };
    }
  } catch {
    // Fallback to default guest state.
  }
  return { signedIn: false, handle: '@studio_host', email: '', channel: 'whatnot' };
}

/**
 * Render the 56 px full-width Co-Host Studio Top Bar.
 *
 * @param props - Live broadcast telemetry, Auto mode, theme, and action callbacks.
 * @returns Full-width `<header>` element.
 */
export function TopBar({
  isBroadcastLive,
  viewerCount,
  elapsedSec,
  obsConnected,
  autoLevel,
  theme,
  onToggleBroadcastLive,
  onOpenSetup,
  onChangeAutoLevel,
  onToggleTheme,
  onOpenHotkeys,
  onGoHome,
}: TopBarProps) {
  const [account, setAccount] = useState<SellerAccountProfile>(() => loadAccountProfile());
  const [menuOpen, setMenuOpen] = useState(false);
  const [handleInput, setHandleInput] = useState(account.handle);
  const [emailInput, setEmailInput] = useState(account.email);
  const [channelInput, setChannelInput] = useState<SellerAccountProfile['channel']>(account.channel);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    try {
      window.localStorage.setItem(ACCOUNT_STORAGE_KEY, JSON.stringify(account));
    } catch {
      // Ignore storage quota errors.
    }
  }, [account]);

  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [menuOpen]);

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

  return (
    <header
      data-testid="studio-topbar"
      className="fixed inset-x-0 top-0 z-50 flex h-[56px] items-center justify-between gap-4 border-b border-[#E4E7EC] bg-white px-4 dark:border-[#232836] dark:bg-[#12151C]"
    >
      {/* Left: Co-Host Logo + Wordmark */}
      <button
        type="button"
        onClick={onGoHome}
        className="flex shrink-0 items-center gap-2.5 text-left whitespace-nowrap cursor-pointer"
        aria-label="Co-Host Studio home"
      >
        <CoHostLogo size={32} />
        <span className="font-display text-[18px] font-bold tracking-[-0.02em] text-[#0F1218] dark:text-[#E8EAF0]">
          Co-Host Studio
        </span>
      </button>

      {/* Center: Status Cluster (LIVE pill, viewers, timer, OBS dot) */}
      <div className="hidden items-center gap-2.5 md:flex">
        <button
          type="button"
          data-testid="topbar-live-btn"
          aria-pressed={isBroadcastLive}
          title={isBroadcastLive ? 'Click to pause live broadcast status' : 'Click to go live'}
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

        <div className="flex h-8 items-center gap-3 rounded-full border border-[#E4E7EC] bg-[#F6F7F9] px-3 font-mono-tabular text-[12px] font-medium text-[#0F1218] dark:border-[#232836] dark:bg-[#181C25] dark:text-[#E8EAF0]">
          <span
            data-testid="topbar-viewer-count"
            className="inline-flex items-center gap-1.5"
            title="Current live viewers"
          >
            <Users className="h-3.5 w-3.5 text-[#14B8A6]" strokeWidth={1.75} aria-hidden="true" />
            <span>{viewerCount}</span>
          </span>
          <span className="h-3 w-px bg-[#E4E7EC] dark:bg-[#232836]" aria-hidden="true" />
          <span data-testid="topbar-live-timer" title="Stream duration">
            {formatStreamTimer(elapsedSec)}
          </span>
        </div>

        <button
          type="button"
          data-testid="topbar-obs-status"
          onClick={onOpenSetup}
          title="Open OBS Browser Source & WebSocket setup"
          className="hidden h-8 items-center gap-1.5 rounded-full border border-[#E4E7EC] bg-[#F6F7F9] px-3 text-[12px] font-medium text-[#5B6474] whitespace-nowrap hover:border-[#14B8A6] hover:text-[#0F1218] lg:inline-flex dark:border-[#232836] dark:bg-[#181C25] dark:text-[#8A91A3] dark:hover:border-[#14B8A6] dark:hover:text-[#E8EAF0] cursor-pointer"
        >
          <span
            className={`h-2 w-2 rounded-full ${obsConnected ? 'bg-[#14B8A6]' : 'bg-[#8A91A3]/60'}`}
            aria-hidden="true"
          />
          <span>{obsConnected ? 'OBS connected' : 'OBS not connected'}</span>
        </button>
      </div>

      {/* Right: Auto Co-Host Segmented Control, Theme Toggle, Hotkeys (?), Account */}
      <div className="flex shrink-0 items-center gap-2">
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
          className="inline-flex h-9 items-center gap-1 rounded-[10px] border border-[#E4E7EC] bg-[#F6F7F9] px-2.5 text-[#5B6474] hover:border-[#14B8A6] hover:text-[#0F1218] dark:border-[#232836] dark:bg-[#181C25] dark:text-[#8A91A3] dark:hover:border-[#14B8A6] dark:hover:text-[#E8EAF0] cursor-pointer"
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
            className={`inline-flex h-9 items-center gap-1.5 rounded-[10px] border px-3 text-[13px] font-medium whitespace-nowrap cursor-pointer ${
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
              <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#E4E7EC] dark:border-[#232836]">
                <div>
                  <h2 className="font-display text-[15px] font-bold text-[#0F1218] dark:text-[#E8EAF0]">
                    Seller Account
                  </h2>
                  <p className="text-[12px] text-[#5B6474] dark:text-[#8A91A3]">
                    Sync your seller handle & stream channel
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
