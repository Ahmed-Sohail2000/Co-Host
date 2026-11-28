/**
 * Live Broadcast Web Dashboard Header & Seller Account Settings
 *
 * Feature Overview:
 * Renders the top header section above the live broadcast stage viewport,
 * giving sellers a clean, realistic live-shopping web dashboard header
 * inspired by modern creator studio & Instagram/Whatnot account settings:
 * - Essential platform overview explaining how Co-Host works for live product
 *   drops, interactive F13 vector overlays, and OBS relay sync.
 * - Prominent Hero Account Sign-In button that opens an inline Instagram-style
 *   Account & Sign-In Settings sheet (seller handle, email, primary live
 *   channel — Whatnot / Instagram Live / YouTube Live — plus sign-in security
 *   and broadcast session toggles persisted safely in `localStorage`).
 * - Streamlined single-row studio toolbar for camera, movable SVG parts,
 *   animated vector build, 9:16 / 16:9 aspect toggle, SVG/OBS source preview,
 *   and OBS relay setup.
 *
 * Use Cases:
 * - Onboarding new sellers immediately with a clear platform description and
 *   accessible account sign-in controls.
 * - Managing seller handle, connected live channel, and sign-in preferences
 *   without leaving the live broadcast screen.
 */

import {
  BadgeCheck,
  Camera,
  CameraOff,
  Check,
  ChevronDown,
  Layers,
  LogIn,
  LogOut,
  Monitor,
  Move,
  ShieldCheck,
  Smartphone,
  Sparkles,
  UserCheck,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import type { StageAspect } from '../types/cohost';
import { logFunctionCall } from '../utils/logger';
import { CoHostLogo } from './CoHostLogo';

export type SellerLiveChannel = 'whatnot' | 'instagram' | 'youtube';

export interface SellerAccountState {
  signedIn: boolean;
  handle: string;
  email: string;
  channel: SellerLiveChannel;
  keepSignedIn: boolean;
  hostApprovalRequired: boolean;
  showHandleBadge: boolean;
}

const ACCOUNT_STORAGE_KEY = 'cohost.sellerAccount.v1';

const DEFAULT_ACCOUNT: SellerAccountState = {
  signedIn: false,
  handle: '@studio.drops',
  email: 'host@cohost.studio',
  channel: 'whatnot',
  keepSignedIn: true,
  hostApprovalRequired: true,
  showHandleBadge: true,
};

const CHANNEL_META: Record<SellerLiveChannel, { label: string; short: string }> = {
  whatnot: { label: 'Whatnot Live', short: 'Whatnot' },
  instagram: { label: 'Instagram Live', short: 'Instagram' },
  youtube: { label: 'YouTube Live', short: 'YouTube' },
};

/**
 * Safely load saved seller account and sign-in preferences from `localStorage`.
 *
 * @returns Normalized `SellerAccountState`.
 */
function loadSellerAccount(): SellerAccountState {
  logFunctionCall('StageDashboardHeader.loadSellerAccount');
  try {
    const raw = window.localStorage.getItem(ACCOUNT_STORAGE_KEY);
    if (!raw) return DEFAULT_ACCOUNT;
    const parsed = JSON.parse(raw) as Partial<SellerAccountState>;
    const channel: SellerLiveChannel =
      parsed.channel === 'instagram' || parsed.channel === 'youtube' ? parsed.channel : 'whatnot';
    return {
      signedIn: parsed.signedIn === true,
      handle:
        typeof parsed.handle === 'string' && parsed.handle.trim()
          ? parsed.handle.trim().slice(0, 32)
          : DEFAULT_ACCOUNT.handle,
      email:
        typeof parsed.email === 'string' && parsed.email.trim()
          ? parsed.email.trim().slice(0, 80)
          : DEFAULT_ACCOUNT.email,
      channel,
      keepSignedIn: parsed.keepSignedIn !== false,
      hostApprovalRequired: parsed.hostApprovalRequired !== false,
      showHandleBadge: parsed.showHandleBadge !== false,
    };
  } catch {
    return DEFAULT_ACCOUNT;
  }
}

/**
 * Persist seller account preferences to `localStorage` safely.
 *
 * @param account - Account preferences to store.
 */
function saveSellerAccount(account: SellerAccountState): void {
  logFunctionCall('StageDashboardHeader.saveSellerAccount', {
    signedIn: account.signedIn,
    channel: account.channel,
  });
  try {
    window.localStorage.setItem(ACCOUNT_STORAGE_KEY, JSON.stringify(account));
  } catch {
    // Ignore storage quota or sandbox restrictions.
  }
}

/**
 * Format a 2-letter monogram avatar label from a seller handle.
 *
 * @param handle - Seller handle such as `@studio.drops`.
 * @returns Two uppercase initials.
 */
function getHandleInitials(handle: string): string {
  const cleaned = handle.replace(/^@+/, '').replace(/[^a-zA-Z0-9]/g, '');
  if (cleaned.length >= 2) return cleaned.slice(0, 2).toUpperCase();
  return 'CH';
}

export interface StageDashboardHeaderProps {
  cameraActive: boolean;
  devices: MediaDeviceInfo[];
  selectedDeviceId: string;
  movePartsMode: boolean;
  aspect: StageAspect;
  useBuiltInObsIframe: boolean;
  obsConnected: boolean;
  onToggleCamera: () => void;
  onSelectCameraDevice: (deviceId: string) => void;
  onToggleMoveParts: () => void;
  onReplayAnimateBuild: () => void;
  onToggleAspect: (next: StageAspect) => void;
  onToggleObsIframe: () => void;
  onOpenSetup: () => void;
}

/**
 * Render the web dashboard header with essential platform description, hero
 * account sign-in button, inline Instagram-style account settings sheet, and
 * streamlined broadcast stage controls.
 *
 * @param props - Camera, F13 SVG, aspect ratio, and OBS toolbar callbacks.
 * @returns Header element matching the focused stage header slot.
 */
export function StageDashboardHeader({
  cameraActive,
  devices,
  selectedDeviceId,
  movePartsMode,
  aspect,
  useBuiltInObsIframe,
  obsConnected,
  onToggleCamera,
  onSelectCameraDevice,
  onToggleMoveParts,
  onReplayAnimateBuild,
  onToggleAspect,
  onToggleObsIframe,
  onOpenSetup,
}: StageDashboardHeaderProps) {
  const [account, setAccount] = useState<SellerAccountState>(() => loadSellerAccount());
  const [accountOpen, setAccountOpen] = useState(false);
  const [draftHandle, setDraftHandle] = useState(account.handle);
  const [draftEmail, setDraftEmail] = useState(account.email);
  const [draftChannel, setDraftChannel] = useState<SellerLiveChannel>(account.channel);
  const [savedFeedback, setSavedFeedback] = useState<string | null>(null);

  const isVertical = aspect === 'vertical';

  useEffect(() => {
    saveSellerAccount(account);
  }, [account]);

  useEffect(() => {
    if (!accountOpen) return;
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        setAccountOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [accountOpen]);

  const openOrToggleAccount = () => {
    logFunctionCall('StageDashboardHeader.toggleAccountPanel', { open: !accountOpen });
    setDraftHandle(account.handle);
    setDraftEmail(account.email);
    setDraftChannel(account.channel);
    setSavedFeedback(null);
    setAccountOpen((v) => !v);
  };

  const handleSaveOrSignIn = (e: React.FormEvent) => {
    e.preventDefault();
    const rawHandle = draftHandle.trim() || DEFAULT_ACCOUNT.handle;
    const normalizedHandle = rawHandle.startsWith('@') ? rawHandle : `@${rawHandle}`;
    const normalizedEmail = draftEmail.trim() || DEFAULT_ACCOUNT.email;

    logFunctionCall('StageDashboardHeader.saveOrSignIn', {
      wasSignedIn: account.signedIn,
      channel: draftChannel,
    });

    const next: SellerAccountState = {
      ...account,
      signedIn: true,
      handle: normalizedHandle.slice(0, 32),
      email: normalizedEmail.slice(0, 80),
      channel: draftChannel,
    };
    setAccount(next);
    setSavedFeedback(account.signedIn ? 'Account settings updated' : 'Signed in to Co-Host Studio');
    window.setTimeout(() => {
      setSavedFeedback(null);
      setAccountOpen(false);
    }, 900);
  };

  const handleSignOut = () => {
    logFunctionCall('StageDashboardHeader.signOut');
    setAccount((prev) => ({ ...prev, signedIn: false }));
    setSavedFeedback('Signed out');
    window.setTimeout(() => setSavedFeedback(null), 1600);
  };

  const handleToggleAccountPref = (
    field: 'keepSignedIn' | 'hostApprovalRequired' | 'showHandleBadge'
  ) => {
    logFunctionCall('StageDashboardHeader.toggleAccountPref', { field });
    setAccount((prev) => ({ ...prev, [field]: !prev[field] }));
  };

  return (
    <div
      data-testid="stage-dashboard-header"
      className="cohost-glass relative z-30 w-full px-3.5 py-2.5"
    >
      {/* Row 1: Creator Platform Header + Essential Description + Hero Account Sign-In CTA */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          {account.signedIn ? (
            <div className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-tr from-[#19E3C4] via-teal-400 to-[#5B6CFF] p-[2px] shadow-xs">
              <div className="flex h-full w-full items-center justify-center rounded-full bg-white font-display text-[11px] font-extrabold text-slate-900 dark:bg-[#0B0D12] dark:text-white">
                {getHandleInitials(account.handle)}
              </div>
              <span
                className="absolute -right-0.5 -bottom-0.5 h-2.5 w-2.5 rounded-full border-2 border-white bg-[#19E3C4] dark:border-[#0B0D12]"
                aria-hidden="true"
              />
            </div>
          ) : (
            <CoHostLogo size={36} className="shrink-0" />
          )}

          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <h1 className="truncate font-display text-[13px] font-bold tracking-tight text-slate-900 dark:text-[#F4F6FA]">
                {account.signedIn && account.showHandleBadge
                  ? account.handle
                  : 'Co-Host Studio'}
              </h1>
              {account.signedIn ? (
                <span
                  data-testid="header-channel-badge"
                  className="inline-flex items-center gap-1 rounded-full bg-teal-50 px-2 py-0.5 text-[10px] font-semibold text-teal-700 dark:bg-[#19E3C4]/12 dark:text-[#19E3C4]"
                >
                  <BadgeCheck className="h-3 w-3 shrink-0" aria-hidden="true" />
                  <span>{CHANNEL_META[account.channel].short}</span>
                </span>
              ) : (
                <span className="inline-flex items-center rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-700 dark:bg-[#5B6CFF]/15 dark:text-[#96A2FF]">
                  Live Shopping AI
                </span>
              )}
            </div>
            <p
              data-testid="platform-header-description"
              className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-[#9AA3B2]"
              title="Host live product drops with interactive F13 vector overlays, AI voice Q&A, and one-click OBS sync."
            >
              Interactive F13 vector overlays, AI voice Q&amp;A &amp; 1-click OBS sync.
            </p>
          </div>
        </div>

        {/* Hero Account Sign-In & Settings CTA Button */}
        <button
          type="button"
          data-testid="account-hero-btn"
          aria-expanded={accountOpen}
          onClick={openOrToggleAccount}
          className={`inline-flex min-h-[34px] shrink-0 items-center gap-1.5 rounded-xl px-3 text-xs font-bold whitespace-nowrap transition-all duration-150 cursor-pointer ${
            account.signedIn
              ? 'border border-slate-200 bg-slate-50 text-slate-800 hover:border-teal-400 hover:bg-teal-50/60 dark:border-white/12 dark:bg-white/6 dark:text-white dark:hover:border-[#19E3C4]/40 dark:hover:bg-white/10'
              : 'bg-teal-600 text-white shadow-sm shadow-teal-600/20 hover:bg-teal-700 active:scale-[0.98] dark:bg-[#19E3C4] dark:text-slate-950 dark:shadow-[#19E3C4]/20 dark:hover:opacity-95'
          }`}
        >
          {account.signedIn ? (
            <>
              <UserCheck className="h-3.5 w-3.5 shrink-0 text-teal-600 dark:text-[#19E3C4]" aria-hidden="true" />
              <span>Account</span>
              <ChevronDown
                className={`h-3.5 w-3.5 shrink-0 transition-transform duration-150 ${
                  accountOpen ? 'rotate-180' : ''
                }`}
                aria-hidden="true"
              />
            </>
          ) : (
            <>
              <LogIn className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Sign in · Account</span>
            </>
          )}
        </button>
      </div>

      {/* Floating Instagram / Whatnot-Style Account Sign-In & Settings Popover (never squishes the stage) */}
      {accountOpen && (
        <div
          data-testid="account-settings-panel"
          className="cohost-panel-enter absolute left-0 right-0 top-full z-40 mt-2 rounded-2xl border border-slate-200/95 bg-white/98 p-3.5 shadow-2xl backdrop-blur-xl dark:border-white/14 dark:bg-[#0D121D]/98"
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="flex items-center gap-1.5">
                <ShieldCheck className="h-4 w-4 text-teal-600 dark:text-[#19E3C4]" aria-hidden="true" />
                <h2 className="font-display text-xs font-bold text-slate-900 dark:text-white">
                  {account.signedIn ? 'Seller Account & Sign-In Settings' : 'Sign in to Co-Host Seller Studio'}
                </h2>
              </div>
              <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                {account.signedIn
                  ? 'Manage your live seller handle, streaming channel, and session sign-in security.'
                  : 'Connect your creator handle to sync live drops, saved F13 overlays, and OBS settings.'}
              </p>
            </div>
            <button
              type="button"
              aria-label="Close account settings"
              onClick={() => setAccountOpen(false)}
              className="flex h-6 w-6 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-white/10 dark:hover:text-white cursor-pointer"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          {/* Concise 3-step Platform How-To Strip when Guest */}
          {!account.signedIn && (
            <div className="mt-2.5 grid grid-cols-3 gap-1.5 rounded-xl bg-slate-50 p-2 text-[10px] text-slate-600 dark:bg-white/[0.04] dark:text-slate-300">
              <div>
                <span className="font-mono-tabular font-bold text-teal-600 dark:text-[#19E3C4]">01</span>{' '}
                Sign in &amp; pick channel
              </div>
              <div>
                <span className="font-mono-tabular font-bold text-teal-600 dark:text-[#19E3C4]">02</span>{' '}
                Pin product &amp; F13 SVG
              </div>
              <div>
                <span className="font-mono-tabular font-bold text-teal-600 dark:text-[#19E3C4]">03</span>{' '}
                Press LIVE to sync OBS
              </div>
            </div>
          )}

          <form onSubmit={handleSaveOrSignIn} className="mt-2.5 space-y-2.5">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <label className="block">
                <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  Seller handle
                </span>
                <input
                  type="text"
                  data-testid="account-handle-input"
                  value={draftHandle}
                  onChange={(e) => setDraftHandle(e.target.value)}
                  placeholder="@yourshop"
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50/70 px-2.5 py-1.5 text-xs font-medium text-slate-900 focus:border-teal-500 focus:bg-white focus:outline-none dark:border-white/12 dark:bg-black/30 dark:text-white dark:focus:border-[#19E3C4]"
                />
              </label>

              <label className="block">
                <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  Account email
                </span>
                <input
                  type="email"
                  data-testid="account-email-input"
                  value={draftEmail}
                  onChange={(e) => setDraftEmail(e.target.value)}
                  placeholder="host@yourshop.com"
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50/70 px-2.5 py-1.5 text-xs font-medium text-slate-900 focus:border-teal-500 focus:bg-white focus:outline-none dark:border-white/12 dark:bg-black/30 dark:text-white dark:focus:border-[#19E3C4]"
                />
              </label>
            </div>

            {/* Live Marketplace Channel Selector */}
            <div>
              <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                Primary live channel
              </span>
              <div className="mt-1 grid grid-cols-3 gap-1.5">
                {(['whatnot', 'instagram', 'youtube'] as SellerLiveChannel[]).map((ch) => {
                  const active = draftChannel === ch;
                  return (
                    <button
                      key={ch}
                      type="button"
                      data-testid={`account-channel-${ch}`}
                      aria-pressed={active}
                      onClick={() => {
                        setDraftChannel(ch);
                        if (account.signedIn) {
                          setAccount((prev) => ({ ...prev, channel: ch }));
                        }
                      }}
                      className={`rounded-xl border px-2 py-1.5 text-[11px] font-semibold transition-colors cursor-pointer ${
                        active
                          ? 'border-teal-500 bg-teal-50 text-teal-800 dark:border-[#19E3C4]/60 dark:bg-[#19E3C4]/14 dark:text-[#19E3C4]'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-white/10 dark:bg-white/[0.03] dark:text-slate-300 dark:hover:bg-white/[0.07]'
                      }`}
                    >
                      {CHANNEL_META[ch].label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Instagram-Style Account & Sign-In Setting Switches */}
            <div className="divide-y divide-slate-100 rounded-xl border border-slate-200/80 bg-slate-50/50 px-2.5 dark:divide-white/8 dark:border-white/10 dark:bg-white/[0.02]">
              {(
                [
                  {
                    key: 'keepSignedIn',
                    label: 'Stay signed in for OBS sessions',
                    desc: 'Keep your seller profile ready across browser reloads.',
                  },
                  {
                    key: 'hostApprovalRequired',
                    label: 'Require host approval on answers',
                    desc: 'Review AI answers before pushing them live on stream.',
                  },
                  {
                    key: 'showHandleBadge',
                    label: 'Display verified seller handle in header',
                    desc: 'Show your @handle and active live marketplace badge.',
                  },
                ] as const
              ).map((item) => {
                const enabled = account[item.key];
                return (
                  <div key={item.key} className="flex items-center justify-between gap-2 py-2">
                    <div className="min-w-0">
                      <p className="text-[11px] font-semibold text-slate-800 dark:text-slate-100">
                        {item.label}
                      </p>
                      <p className="text-[10px] text-slate-500 dark:text-slate-400">{item.desc}</p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={enabled}
                      data-testid={`account-pref-${item.key}`}
                      onClick={() => handleToggleAccountPref(item.key)}
                      className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                        enabled ? 'bg-teal-600 dark:bg-[#19E3C4]' : 'bg-slate-300 dark:bg-white/20'
                      }`}
                    >
                      <span
                        className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow-xs transition-transform ${
                          enabled ? 'translate-x-[18px] dark:bg-slate-950' : 'translate-x-[3px]'
                        }`}
                      />
                    </button>
                  </div>
                );
              })}
            </div>

            {/* Footer Action Buttons */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
              {account.signedIn ? (
                <button
                  type="button"
                  data-testid="account-signout-btn"
                  onClick={handleSignOut}
                  className="inline-flex min-h-[32px] items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-2.5 text-[11px] font-semibold text-rose-700 hover:bg-rose-100 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300 dark:hover:bg-rose-500/20 cursor-pointer"
                >
                  <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Sign out</span>
                </button>
              ) : (
                <span className="text-[10px] text-slate-400 dark:text-slate-500">
                  Saved locally in your browser studio
                </span>
              )}

              <div className="flex items-center gap-2">
                {savedFeedback && (
                  <span
                    data-testid="account-saved-notice"
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-teal-700 dark:text-[#19E3C4]"
                  >
                    <Check className="h-3.5 w-3.5" aria-hidden="true" />
                    {savedFeedback}
                  </span>
                )}
                <button
                  type="submit"
                  data-testid="account-submit-btn"
                  className="inline-flex min-h-[32px] items-center gap-1.5 rounded-xl bg-teal-600 px-3.5 text-xs font-bold text-white hover:bg-teal-700 dark:bg-[#19E3C4] dark:text-slate-950 dark:hover:opacity-90 cursor-pointer"
                >
                  <span>{account.signedIn ? 'Save Settings' : 'Sign in to Studio'}</span>
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Row 2: Compact, Simplified Studio Broadcast Controls */}
      <div className="mt-2 flex flex-wrap items-center justify-between gap-1.5 border-t border-slate-200/75 pt-2 dark:border-white/8">
        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            data-testid="stage-camera-toggle-btn"
            onClick={onToggleCamera}
            className={`inline-flex min-h-[28px] items-center gap-1 rounded-lg px-2 text-[11px] font-semibold whitespace-nowrap transition-colors cursor-pointer ${
              cameraActive
                ? 'border border-teal-500/40 bg-teal-500/12 text-teal-700 dark:border-[#19E3C4]/40 dark:bg-[#19E3C4]/15 dark:text-[#19E3C4]'
                : 'border border-slate-200/90 bg-slate-50/80 text-slate-700 hover:bg-slate-100 dark:border-white/10 dark:bg-white/5 dark:text-slate-200 dark:hover:bg-white/10'
            }`}
          >
            {cameraActive ? (
              <>
                <CameraOff className="h-3 w-3 shrink-0" aria-hidden="true" />
                <span>Stop cam</span>
              </>
            ) : (
              <>
                <Camera className="h-3 w-3 shrink-0" aria-hidden="true" />
                <span>Start cam</span>
              </>
            )}
          </button>

          {devices.length > 0 && cameraActive && (
            <select
              aria-label="Choose camera device"
              value={selectedDeviceId}
              onChange={(e) => onSelectCameraDevice(e.target.value)}
              className="min-h-[28px] max-w-[125px] truncate rounded-lg border border-slate-200 bg-white px-2 text-[11px] text-slate-800 dark:border-white/10 dark:bg-black/50 dark:text-slate-200"
            >
              {devices.map((d, idx) => (
                <option key={d.deviceId} value={d.deviceId}>
                  {d.label || `Camera ${idx + 1}`}
                </option>
              ))}
            </select>
          )}

          <button
            type="button"
            data-testid="toggle-move-parts-btn"
            aria-pressed={movePartsMode}
            title="Move individual SVG labels & vector parts (M)"
            onClick={onToggleMoveParts}
            className={`inline-flex min-h-[28px] items-center gap-1 rounded-lg border px-2 text-[11px] font-semibold whitespace-nowrap transition-colors cursor-pointer ${
              movePartsMode
                ? 'border-teal-600 bg-teal-600 text-white dark:border-[#19E3C4] dark:bg-[#19E3C4] dark:text-slate-950'
                : 'border-slate-200/90 bg-slate-50/80 text-slate-700 hover:bg-slate-100 dark:border-white/10 dark:bg-white/5 dark:text-slate-300 dark:hover:bg-white/10'
            }`}
          >
            <Move className="h-3 w-3 shrink-0" aria-hidden="true" />
            <span>{movePartsMode ? 'Moving' : 'Move'}</span>
          </button>

          <button
            type="button"
            data-testid="animate-build-btn"
            title="Replay progressive F13 SVG stroke build animation (A)"
            onClick={onReplayAnimateBuild}
            className="inline-flex min-h-[28px] items-center gap-1 rounded-lg border border-slate-200/90 bg-slate-50/80 px-2 text-[11px] font-semibold text-slate-700 whitespace-nowrap transition-colors hover:border-teal-400 hover:bg-teal-50 hover:text-teal-700 dark:border-white/10 dark:bg-white/5 dark:text-slate-300 dark:hover:bg-white/10 cursor-pointer"
          >
            <Sparkles className="h-3 w-3 shrink-0 text-teal-600 dark:text-[#19E3C4]" aria-hidden="true" />
            <span>Animate</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1">
          <div
            role="group"
            aria-label="Stage aspect ratio"
            className="flex items-center rounded-lg border border-slate-200/90 bg-slate-100/90 p-0.5 text-[10px] dark:border-white/10 dark:bg-black/40"
          >
            <button
              type="button"
              data-testid="aspect-vertical-btn"
              aria-pressed={isVertical}
              onClick={() => onToggleAspect('vertical')}
              className={`inline-flex min-h-[22px] items-center gap-1 rounded-md px-1.5 font-semibold whitespace-nowrap cursor-pointer ${
                isVertical
                  ? 'bg-teal-600 text-white shadow-xs dark:bg-[#19E3C4] dark:text-slate-950'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
              }`}
            >
              <Smartphone className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
              <span>9:16</span>
            </button>
            <button
              type="button"
              data-testid="aspect-landscape-btn"
              aria-pressed={!isVertical}
              onClick={() => onToggleAspect('landscape')}
              className={`inline-flex min-h-[22px] items-center gap-1 rounded-md px-1.5 font-semibold whitespace-nowrap cursor-pointer ${
                !isVertical
                  ? 'bg-teal-600 text-white shadow-xs dark:bg-[#19E3C4] dark:text-slate-950'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
              }`}
            >
              <Monitor className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
              <span>16:9</span>
            </button>
          </div>

          <button
            type="button"
            data-testid="toggle-obs-iframe-btn"
            aria-pressed={useBuiltInObsIframe}
            title="Switch between Interactive SVG editor and live /obs/overlay preview"
            onClick={onToggleObsIframe}
            className={`inline-flex min-h-[28px] items-center gap-1 rounded-lg border px-2 text-[11px] font-semibold whitespace-nowrap cursor-pointer ${
              useBuiltInObsIframe
                ? 'border-teal-500/50 bg-teal-500/12 text-teal-700 dark:border-[#19E3C4]/50 dark:bg-[#19E3C4]/15 dark:text-[#19E3C4]'
                : 'border-slate-200/90 bg-slate-50/80 text-slate-700 hover:bg-slate-100 dark:border-white/10 dark:bg-white/5 dark:text-slate-300 dark:hover:bg-white/10'
            }`}
          >
            <Layers className="h-3 w-3 shrink-0" aria-hidden="true" />
            <span>{useBuiltInObsIframe ? 'OBS View' : 'SVG'}</span>
          </button>

          <button
            type="button"
            data-testid="obs-status-pill"
            onClick={onOpenSetup}
            className={`inline-flex min-h-[28px] items-center gap-1.5 rounded-lg border px-2 text-[11px] font-semibold whitespace-nowrap transition-colors cursor-pointer ${
              obsConnected
                ? 'border-teal-500/40 bg-teal-500/12 text-teal-700 dark:border-[#19E3C4]/40 dark:bg-[#19E3C4]/12 dark:text-[#19E3C4]'
                : 'border-teal-500/30 bg-teal-50/70 text-teal-800 hover:bg-teal-100/70 dark:border-white/10 dark:bg-white/5 dark:text-slate-200 dark:hover:bg-white/10'
            }`}
          >
            <span
              className="h-1.5 w-1.5 shrink-0 rounded-full bg-teal-500 dark:bg-[#19E3C4]"
              aria-hidden="true"
            />
            <span>{obsConnected ? 'OBS Live' : 'OBS Relay'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
