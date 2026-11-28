/**
 * Left Navigation Rail (Desktop) & Bottom Tab Bar (Mobile < 1100px)
 *
 * Feature Overview:
 * Provides Co-Host's primary 4-screen navigation (**Live**, **Products**,
 * **Dashboard**, **Credits**), a Daylight Light / Studio Dark theme toggle,
 * a **Hotkeys (`?`)** trigger, and the **Setup** gear trigger for the OBS
 * Browser Source & WebSocket checklist drawer.
 *
 * Use Cases:
 * - Keeping maximum horizontal canvas width for the 3-column Live Studio.
 * - Switching smoothly between Daylight Light Mode and Studio Dark Mode.
 * - Delivering one-handed mobile live-stream navigation on phones.
 */

import {
  BarChart3,
  Keyboard,
  Moon,
  Package,
  Radio,
  Settings,
  ShieldCheck,
  Sun,
} from 'lucide-react';
import type { ActiveScreen } from '../types/cohost';
import { logFunctionCall } from '../utils/logger';

interface NavRailProps {
  activeScreen: ActiveScreen;
  obsConnected: boolean;
  theme: 'light' | 'dark';
  onSelectScreen: (screen: ActiveScreen) => void;
  onToggleTheme: () => void;
  onOpenHotkeys: () => void;
  onOpenSetup: () => void;
}

const NAV_ITEMS: Array<{
  id: ActiveScreen;
  label: string;
  Icon: typeof Radio;
}> = [
  { id: 'live', label: 'Live', Icon: Radio },
  { id: 'products', label: 'Products', Icon: Package },
  { id: 'dashboard', label: 'Dashboard', Icon: BarChart3 },
  { id: 'credits', label: 'Credits', Icon: ShieldCheck },
];

/**
 * Render the responsive Co-Host navigation rail and mobile bottom bar.
 *
 * @param props - Active screen, OBS status, theme state, and rail triggers.
 * @returns Desktop left rail + mobile bottom navigation bar.
 */
export function NavRail({
  activeScreen,
  obsConnected,
  theme,
  onSelectScreen,
  onToggleTheme,
  onOpenHotkeys,
  onOpenSetup,
}: NavRailProps) {
  const handleSelect = (screen: ActiveScreen) => {
    logFunctionCall('NavRail.onSelectScreen', { screen });
    onSelectScreen(screen);
  };

  return (
    <>
      {/* Desktop Left Navigation Rail (>= 1100px) */}
      <aside
        aria-label="Primary navigation"
        className="fixed inset-y-0 left-0 z-40 hidden w-[76px] flex-col items-center justify-between border-r border-slate-200/90 bg-white/95 py-4 shadow-[1px_0_20px_rgba(15,23,42,0.04)] backdrop-blur-md dark:border-white/10 dark:bg-[#0B0D14]/95 min-[1100px]:flex"
      >
        <div className="flex flex-col items-center gap-6">
          <a
            href="#live"
            aria-label="Co-Host Live Studio"
            onClick={(e) => {
              e.preventDefault();
              handleSelect('live');
            }}
            className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-teal-500 to-teal-700 font-display text-sm font-extrabold tracking-tight text-white shadow-md shadow-teal-600/20 transition-transform hover:scale-105 dark:from-[#19E3C4] dark:to-teal-400 dark:text-slate-950"
          >
            CH
          </a>

          <nav role="tablist" aria-label="Screens" className="flex flex-col items-center gap-1.5">
            {NAV_ITEMS.map(({ id, label, Icon }) => {
              const isActive = activeScreen === id;
              return (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  aria-label={label}
                  data-testid={`nav-rail-${id}`}
                  onClick={() => handleSelect(id)}
                  className={`group flex min-h-[54px] w-[60px] flex-col items-center justify-center gap-1 rounded-2xl px-1.5 py-2 text-[11px] font-semibold transition-all cursor-pointer ${
                    isActive
                      ? 'bg-teal-500/12 text-teal-700 ring-1 ring-teal-500/25 dark:bg-[#19E3C4]/15 dark:text-[#19E3C4] dark:ring-[#19E3C4]/30'
                      : 'text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-white/5 dark:hover:text-slate-100'
                  }`}
                >
                  <Icon className="h-[19px] w-[19px] shrink-0" aria-hidden="true" />
                  <span className="whitespace-nowrap leading-none">{label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        {/* Utility Stack: Theme Toggle, Hotkeys (?), and OBS Setup */}
        <div className="flex flex-col items-center gap-1.5">
          <button
            type="button"
            data-testid="theme-toggle-btn"
            aria-label={theme === 'light' ? 'Switch to dark studio mode' : 'Switch to light daylight mode'}
            title={theme === 'light' ? 'Switch to Dark Mode' : 'Switch to Light Mode'}
            onClick={() => {
              logFunctionCall('NavRail.onToggleTheme', { current: theme });
              onToggleTheme();
            }}
            className="flex h-10 w-[56px] items-center justify-center rounded-xl text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-white/8 dark:hover:text-white cursor-pointer"
          >
            {theme === 'light' ? (
              <Moon className="h-[18px] w-[18px]" aria-hidden="true" />
            ) : (
              <Sun className="h-[18px] w-[18px] text-[#FFB020]" aria-hidden="true" />
            )}
          </button>

          <button
            type="button"
            data-testid="open-hotkeys-btn"
            aria-label="Keyboard shortcuts"
            title="Keyboard shortcuts (?)"
            onClick={() => {
              logFunctionCall('NavRail.openHotkeys');
              onOpenHotkeys();
            }}
            className="flex h-10 w-[56px] items-center justify-center rounded-xl text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-white/8 dark:hover:text-white cursor-pointer"
          >
            <Keyboard className="h-[18px] w-[18px]" aria-hidden="true" />
          </button>

          <button
            type="button"
            data-testid="open-setup-rail-btn"
            aria-label="OBS and server setup"
            onClick={() => {
              logFunctionCall('NavRail.openSetup');
              onOpenSetup();
            }}
            className="relative flex min-h-[50px] w-[60px] flex-col items-center justify-center gap-1 rounded-2xl text-[11px] font-semibold text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-white/5 dark:hover:text-white cursor-pointer"
          >
            <Settings className="h-[19px] w-[19px] shrink-0" aria-hidden="true" />
            <span className="whitespace-nowrap leading-none">Setup</span>
            {obsConnected && <span className="sr-only">OBS connected</span>}
          </button>
        </div>
      </aside>

      {/* Mobile Bottom Tab Bar (< 1100px, height 60px <= 15% of 844px viewport) */}
      <nav
        aria-label="Mobile navigation"
        className="fixed inset-x-0 bottom-0 z-40 grid h-[60px] grid-cols-5 border-t border-slate-200 bg-white/95 backdrop-blur-md dark:border-white/10 dark:bg-[#0B0D14]/95 min-[1100px]:hidden"
      >
        {NAV_ITEMS.map(({ id, label, Icon }) => {
          const isActive = activeScreen === id;
          return (
            <button
              key={id}
              type="button"
              aria-current={isActive ? 'page' : undefined}
              aria-label={label}
              onClick={() => handleSelect(id)}
              className={`flex min-h-[44px] flex-col items-center justify-center gap-0.5 text-[10px] font-semibold transition-colors cursor-pointer ${
                isActive
                  ? 'text-teal-700 dark:text-[#19E3C4]'
                  : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
              }`}
            >
              <Icon className="h-5 w-5 shrink-0" aria-hidden="true" />
              <span className="whitespace-nowrap">{label}</span>
            </button>
          );
        })}
        <button
          type="button"
          aria-label="OBS and server setup"
          onClick={onOpenSetup}
          className="flex min-h-[44px] flex-col items-center justify-center gap-0.5 text-[10px] font-semibold text-slate-500 transition-colors hover:text-slate-900 dark:text-slate-400 dark:hover:text-white cursor-pointer"
        >
          <Settings className="h-5 w-5 shrink-0" aria-hidden="true" />
          <span className="whitespace-nowrap">Setup</span>
        </button>
      </nav>
    </>
  );
}
