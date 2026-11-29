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
      <div className="cohost-panel-enter w-full max-w-lg overflow-hidden rounded-2xl border border-[#E4E7EC] bg-white text-[#0F1218] shadow-2xl dark:border-[#232836] dark:bg-[#12151C] dark:text-[#E8EAF0]">
        <div className="flex items-center justify-between border-b border-[#E4E7EC] px-5 py-4 dark:border-[#232836]">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#14B8A6]/12 text-[#14B8A6]">
              <Keyboard className="h-4 w-4" aria-hidden="true" />
            </span>
            <div>
              <h2 id="hotkeys-modal-title" className="font-display text-lg font-bold">
                Co-Host Studio Hotkeys
              </h2>
              <p className="text-xs text-[#5B6474] dark:text-[#8A91A3]">
                Active whenever you are not typing inside a form field.
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close keyboard shortcuts"
            data-testid="close-hotkeys-modal-btn"
            onClick={onClose}
            className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#E4E7EC] text-[#5B6474] transition-colors hover:bg-[#F6F7F9] hover:text-[#0F1218] dark:border-[#232836] dark:text-[#8A91A3] dark:hover:bg-[#181C25] dark:hover:text-[#E8EAF0] cursor-pointer"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="max-h-[65vh] divide-y divide-[#E4E7EC]/70 overflow-y-auto px-5 py-2 dark:divide-[#232836]">
          {APP_CONFIG.hotkeys.map((item) => (
            <div
              key={item.key}
              className="flex items-center justify-between gap-4 py-2.5 text-sm"
            >
              <span className="text-[#0F1218] dark:text-[#E8EAF0]">{item.action}</span>
              <kbd className="inline-flex shrink-0 min-w-[44px] items-center justify-center rounded-lg border border-[#E4E7EC] bg-[#F6F7F9] px-2.5 py-1 font-mono-tabular text-xs font-bold text-[#0F1218] dark:border-[#232836] dark:bg-[#181C25] dark:text-[#14B8A6]">
                {item.key}
              </kbd>
            </div>
          ))}
        </div>

        <div className="flex items-center justify-between border-t border-[#E4E7EC] bg-[#F6F7F9] px-5 py-3 text-xs text-[#5B6474] dark:border-[#232836] dark:bg-[#0B0D12] dark:text-[#8A91A3]">
          <span>Tip: Press P to flip Drawing ↔ Photo, or Shift+1–4 to snap the F13 zone.</span>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-[#14B8A6] px-3 py-1.5 text-xs font-semibold text-[#0B0D12] transition-opacity hover:opacity-90 cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
