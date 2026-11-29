/**
 * Left Navigation Rail (72px Desktop below 56px TopBar) & Mobile Bottom Bar
 *
 * Feature Overview:
 * Provides clean 4-screen studio navigation (`Live`, `Products`, `Dashboard`,
 * `Credits`) with `Setup` anchored at the bottom. The active screen receives a
 * crisp `#14B8A6` teal pill background and clear label.
 *
 * Live Show Use Cases:
 * - Switching quickly between Live broadcast, Product editor, ClickHouse Dashboard,
 *   and Aikido/Partner Credits while preserving maximum canvas width.
 *
 * Inputs / Outputs:
 * - Receives `activeScreen`, `obsConnected`, `onSelectScreen`, `onOpenSetup`.
 *
 * Partners Used:
 * - OBS Studio (Setup drawer trigger).
 */

import { BarChart3, Package, Radio, Settings, ShieldCheck } from 'lucide-react';
import { logFunctionCall } from '../logger';
import type { ActiveScreen } from '../types/cohost';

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
 * Render the 72px desktop left rail (under the 56px TopBar) and mobile bottom bar.
 *
 * @param props - Active screen, OBS connection flag, and navigation handlers.
 * @returns Responsive navigation elements.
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
      {/* Desktop Left Navigation Rail (72px wide, below 56px TopBar) */}
      <aside
        aria-label="Primary navigation"
        className="fixed top-[56px] bottom-0 left-0 z-40 hidden w-[72px] flex-col items-center justify-between border-r border-[#E4E7EC] bg-white py-3 dark:border-[#232836] dark:bg-[#12151C] min-[1100px]:flex"
      >
        <nav role="tablist" aria-label="Studio screens" className="flex flex-col items-center gap-2">
          {NAV_ITEMS.map(({ id, label, Icon }) => {
            const isActive = activeScreen === id;
            return (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={isActive}
                aria-label={label}
                title={label}
                data-testid={`nav-rail-${id}`}
                onClick={() => handleSelect(id)}
                className={`flex w-[58px] flex-col items-center justify-center gap-1 rounded-[14px] px-1 py-2 text-[11px] font-medium whitespace-nowrap cursor-pointer ${
                  isActive
                    ? 'bg-[#14B8A6] font-semibold text-[#0B0D12]'
                    : 'text-[#5B6474] hover:bg-[#F6F7F9] hover:text-[#0F1218] dark:text-[#8A91A3] dark:hover:bg-[#181C25] dark:hover:text-[#E8EAF0]'
                }`}
              >
                <Icon className="h-[18px] w-[18px] shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <span className="leading-none">{label}</span>
              </button>
            );
          })}
        </nav>

        <button
          type="button"
          data-testid="open-setup-rail-btn"
          aria-label="OBS and server setup"
          title="OBS & Server Setup"
          onClick={() => {
            logFunctionCall('NavRail.openSetup');
            onOpenSetup();
          }}
          className="relative flex w-[58px] flex-col items-center justify-center gap-1 rounded-[14px] px-1 py-2 text-[11px] font-medium text-[#5B6474] hover:bg-[#F6F7F9] hover:text-[#0F1218] dark:text-[#8A91A3] dark:hover:bg-[#181C25] dark:hover:text-[#E8EAF0] cursor-pointer"
        >
          <Settings className="h-[18px] w-[18px] shrink-0" strokeWidth={1.75} aria-hidden="true" />
          <span className="leading-none">Setup</span>
          {obsConnected && (
            <span
              className="absolute top-1.5 right-2 h-2 w-2 rounded-full bg-[#14B8A6]"
              aria-hidden="true"
            />
          )}
        </button>
      </aside>

      {/* Mobile Bottom Tab Bar (< 1100px) */}
      <nav
        aria-label="Mobile navigation"
        className="fixed inset-x-0 bottom-0 z-40 grid h-[58px] grid-cols-5 border-t border-[#E4E7EC] bg-white dark:border-[#232836] dark:bg-[#12151C] min-[1100px]:hidden"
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
              className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium cursor-pointer ${
                isActive
                  ? 'text-[#14B8A6] font-semibold'
                  : 'text-[#5B6474] dark:text-[#8A91A3]'
              }`}
            >
              <Icon className="h-[18px] w-[18px]" strokeWidth={1.75} aria-hidden="true" />
              <span>{label}</span>
            </button>
          );
        })}
        <button
          type="button"
          aria-label="OBS and server setup"
          onClick={onOpenSetup}
          className="flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium text-[#5B6474] dark:text-[#8A91A3] cursor-pointer"
        >
          <Settings className="h-[18px] w-[18px]" strokeWidth={1.75} aria-hidden="true" />
          <span>Setup</span>
        </button>
      </nav>
    </>
  );
}
