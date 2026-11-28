/**
 * Three-Zone Top Navigation Bar for Co-Host
 *
 * Feature Overview:
 * Implements the clean single-row, three-zone header contract:
 * - Zone 1 (left): Single-line `Co-Host` brand wordmark.
 * - Zone 2 (center): Four single-line navigation tabs (`Live`, `Products`,
 *   `Dashboard`, `Credits`) with accessible `role="tablist"` semantics.
 * - Zone 3 (right): Single primary utility action (`Settings`) to configure
 *   the local server URL and studio theme.
 *
 * Use Cases:
 * - Fast single-click switching between Live show control, Product prep,
 *   ClickHouse analytics Dashboard, and Partner Credits.
 * - Mobile responsive layout that keeps sticky header height compact (<= 15% VH).
 */

import { Settings } from 'lucide-react';
import type { ActiveScreen } from '../types/cohost';
import { logFunctionCall } from '../utils/logger';

interface TopBarProps {
  activeScreen: ActiveScreen;
  onSelectScreen: (screen: ActiveScreen) => void;
  onOpenSettings: () => void;
}

const NAV_ITEMS: ReadonlyArray<{ id: ActiveScreen; label: string }> = [
  { id: 'live', label: 'Live' },
  { id: 'products', label: 'Products' },
  { id: 'dashboard', label: 'Dashboard' },
  { id: 'credits', label: 'Credits' },
];

/**
 * Render the three-zone top navigation bar for Co-Host.
 *
 * @param props - Active screen state and navigation/settings callbacks.
 * @returns Header element.
 */
export function TopBar({ activeScreen, onSelectScreen, onOpenSettings }: TopBarProps) {
  const handleSelect = (screen: ActiveScreen) => {
    logFunctionCall('TopBar.onSelectScreen', { screen });
    onSelectScreen(screen);
  };

  return (
    <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur dark:border-slate-800 dark:bg-slate-950/95">
      <div className="mx-auto flex max-w-[1400px] items-center justify-between gap-4 px-4 py-3 sm:gap-8 sm:px-6">
        {/* Zone 1: Single-line brand wordmark */}
        <a
          href="#live"
          onClick={(e) => {
            e.preventDefault();
            handleSelect('live');
          }}
          className="font-display text-lg font-bold tracking-tight text-slate-950 whitespace-nowrap shrink-0 dark:text-white"
        >
          Co-Host
        </a>

        {/* Zone 2: Clean single-line navigation links */}
        <nav
          aria-label="Primary navigation"
          role="tablist"
          className="hidden items-center gap-6 md:flex"
        >
          {NAV_ITEMS.map((item) => {
            const isActive = activeScreen === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => handleSelect(item.id)}
                className={`relative py-1.5 text-sm font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  isActive
                    ? 'text-blue-600 dark:text-blue-400'
                    : 'text-slate-600 hover:text-slate-950 dark:text-slate-400 dark:hover:text-white'
                }`}
              >
                {item.label}
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-0 -bottom-[13px] h-0.5 bg-blue-600 dark:bg-blue-400"
                  />
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Single primary action */}
        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={() => {
              logFunctionCall('TopBar.onOpenSettings');
              onOpenSettings();
            }}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-900 whitespace-nowrap shrink-0 transition-colors hover:bg-slate-50 cursor-pointer dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800"
          >
            <Settings className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Settings</span>
          </button>
        </div>
      </div>

      {/* Compact mobile tab strip */}
      <nav
        aria-label="Mobile navigation"
        role="tablist"
        className="grid grid-cols-4 border-t border-slate-200 bg-slate-50 md:hidden dark:border-slate-800 dark:bg-slate-900"
      >
        {NAV_ITEMS.map((item) => {
          const isActive = activeScreen === item.id;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => handleSelect(item.id)}
              className={`min-h-[44px] px-2 text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                isActive
                  ? 'border-b-2 border-blue-600 bg-white text-blue-600 dark:border-blue-400 dark:bg-slate-950 dark:text-blue-400'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </nav>
    </header>
  );
}
