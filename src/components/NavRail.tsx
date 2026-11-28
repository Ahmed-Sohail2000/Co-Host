/**
 * Left Navigation Rail (Desktop) & Bottom Tab Bar (Mobile < 1100px)
 *
 * Feature Overview:
 * Provides Co-Host's primary 4-screen navigation (**Live**, **Products**,
 * **Dashboard**, **Credits**) plus the **Setup** gear trigger for the OBS
 * checklist drawer. Uses a compact 72px dark glass left rail on desktop
 * (>= 1100px) and transitions into a thumb-zone fixed bottom navigation bar
 * (<= 64px height, strictly <= 15% mobile viewport cap) on smaller screens.
 *
 * Use Cases:
 * - Keeping maximum horizontal canvas width for the 3-column Live Studio.
 * - Delivering one-handed mobile live-stream navigation on phones.
 */

import { BarChart3, Package, Radio, Settings, ShieldCheck } from 'lucide-react';
import type { ActiveScreen } from '../types/cohost';
import { logFunctionCall } from '../utils/logger';

interface NavRailProps {
  activeScreen: ActiveScreen;
  obsConnected: boolean;
  onSelectScreen: (screen: ActiveScreen) => void;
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
 * @param props - Active screen, OBS status, screen switcher, and Setup drawer trigger.
 * @returns Desktop left rail + mobile bottom navigation bar.
 */
export function NavRail({
  activeScreen,
  obsConnected,
  onSelectScreen,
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
        className="fixed inset-y-0 left-0 z-40 hidden w-[76px] flex-col items-center justify-between border-r border-white/10 bg-[#0B0D14]/95 py-4 backdrop-blur-md min-[1100px]:flex"
      >
        <div className="flex flex-col items-center gap-6">
          <a
            href="#live"
            aria-label="Co-Host Live Studio"
            onClick={(e) => {
              e.preventDefault();
              handleSelect('live');
            }}
            className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#19E3C4] font-display text-sm font-extrabold tracking-tight text-slate-950 transition-transform hover:scale-105"
          >
            CH
          </a>

          <nav role="tablist" aria-label="Screens" className="flex flex-col items-center gap-2">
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
                  className={`group flex min-h-[54px] w-[60px] flex-col items-center justify-center gap-1 rounded-2xl px-1.5 py-2 text-[11px] font-medium transition-colors cursor-pointer ${
                    isActive
                      ? 'bg-[#19E3C4]/15 text-[#19E3C4]'
                      : 'text-slate-400 hover:bg-white/5 hover:text-slate-100'
                  }`}
                >
                  <Icon className="h-[19px] w-[19px] shrink-0" aria-hidden="true" />
                  <span className="whitespace-nowrap leading-none">{label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <button
          type="button"
          data-testid="open-setup-rail-btn"
          aria-label="OBS and server setup"
          onClick={() => {
            logFunctionCall('NavRail.openSetup');
            onOpenSetup();
          }}
          className="relative flex min-h-[52px] w-[60px] flex-col items-center justify-center gap-1 rounded-2xl text-[11px] font-medium text-slate-400 transition-colors hover:bg-white/5 hover:text-white cursor-pointer"
        >
          <Settings className="h-[19px] w-[19px] shrink-0" aria-hidden="true" />
          <span className="whitespace-nowrap leading-none">Setup</span>
          {obsConnected && (
            <span
              className="sr-only"
            >
              OBS connected
            </span>
          )}
        </button>
      </aside>

      {/* Mobile Bottom Tab Bar (< 1100px, height 60px <= 15% of 844px viewport) */}
      <nav
        aria-label="Mobile navigation"
        className="fixed inset-x-0 bottom-0 z-40 grid h-[60px] grid-cols-5 border-t border-white/10 bg-[#0B0D14]/95 backdrop-blur-md min-[1100px]:hidden"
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
              className={`flex min-h-[44px] flex-col items-center justify-center gap-0.5 text-[10px] font-medium transition-colors cursor-pointer ${
                isActive ? 'text-[#19E3C4]' : 'text-slate-400 hover:text-slate-100'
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
          className="flex min-h-[44px] flex-col items-center justify-center gap-0.5 text-[10px] font-medium text-slate-400 transition-colors hover:text-white cursor-pointer"
        >
          <Settings className="h-5 w-5 shrink-0" aria-hidden="true" />
          <span className="whitespace-nowrap">Setup</span>
        </button>
      </nav>
    </>
  );
}
