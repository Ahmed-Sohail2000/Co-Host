/**
 * Keyboard Shortcuts / Hotkeys Modal for Co-Host
 *
 * Feature Overview:
 * Displays every live-studio keyboard shortcut configured in
 * `APP_CONFIG.hotkeys` inside an accessible Daylight/Dark modal dialog so
 * hosts can operate the broadcast stage hands-free during live shopping shows.
 *
 * Use Cases:
 * - Press `?` anywhere outside text inputs or click the Hotkeys button in the
 *   navigation rail / Show Tray to inspect available broadcast shortcuts.
 */

import { Keyboard, X } from 'lucide-react';
import { APP_CONFIG } from '../config/appConfig';

interface HotkeysModalProps {
  isOpen: boolean;
  onClose: () => void;
}

/**
 * Render the accessible Co-Host Keyboard Shortcuts modal.
 *
 * @param props - Visibility state and close callback.
 * @returns Modal dialog or `null` when closed.
 */
export function HotkeysModal({ isOpen, onClose }: HotkeysModalProps) {
  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="hotkeys-modal-title"
      data-testid="hotkeys-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="cohost-panel-enter w-full max-w-lg overflow-hidden rounded-2xl border border-slate-200 bg-white text-slate-900 shadow-2xl dark:border-white/12 dark:bg-[#0D111A] dark:text-slate-100">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-white/10">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-teal-500/12 text-teal-700 dark:bg-[#19E3C4]/15 dark:text-[#19E3C4]">
              <Keyboard className="h-4 w-4" aria-hidden="true" />
            </span>
            <div>
              <h2 id="hotkeys-modal-title" className="font-display text-lg font-bold">
                Live Studio Hotkeys
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Active whenever you are not typing inside a form field.
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close keyboard shortcuts"
            data-testid="close-hotkeys-modal-btn"
            onClick={onClose}
            className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:border-white/10 dark:text-slate-400 dark:hover:bg-white/10 dark:hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="divide-y divide-slate-100 px-5 py-2 dark:divide-white/8">
          {APP_CONFIG.hotkeys.map((item) => (
            <div
              key={item.key}
              className="flex items-center justify-between gap-4 py-3 text-sm"
            >
              <span className="text-slate-700 dark:text-slate-200">{item.action}</span>
              <kbd className="inline-flex min-w-[44px] items-center justify-center rounded-lg border border-slate-300 bg-slate-100 px-2.5 py-1 font-mono-tabular text-xs font-bold text-slate-800 shadow-[0_1px_0_rgba(15,23,42,0.08)] dark:border-white/15 dark:bg-white/8 dark:text-[#19E3C4]">
                {item.key}
              </kbd>
            </div>
          ))}
        </div>

        <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50 px-5 py-3 text-xs text-slate-500 dark:border-white/10 dark:bg-black/25 dark:text-slate-400">
          <span>Tip: Press M on Live Stage to drag SVG labels & parts.</span>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-teal-600 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-teal-700 dark:bg-[#19E3C4] dark:text-slate-950 dark:hover:opacity-90 cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
