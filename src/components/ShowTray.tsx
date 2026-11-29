/**
 * Bottom Show Tray for Co-Host Studio (`src/components/ShowTray.tsx`)
 *
 * Feature Overview:
 * Docked 112 px horizontal product strip at the bottom of the Live screen
 * (always visible within 1080p viewport without scrolling) plus a slide-up
 * sheet on narrow viewports (< 1100 px):
 * - Fixed 240 px product cards with sanitized F13 SVG thumbnail (or `"No drawing"`
 *   placeholder with one-click `"Draw"` button), mono slot number, truncated name,
 *   warm-gold `#F5B544` mono price, ClickHouse question count, live status dot
 *   (`Ready` / `Drawing… Xs` timer / `No drawing`), and `Pin` action.
 * - Active pinned product glows with `#14B8A6` border + `.cohost-active-glow`.
 * - Drag cards to reorder live show sequence.
 * - `"+ Add product"` card + right-side mono hotkey hints (`Alt+1–9`, `1–9`, `P`, `B`, `V`, `?`).
 *
 * Live Show Use Cases:
 * - Switching the active product mid-stream with 1 click or `Alt+1–9`.
 * - Seeing which items have F13 drawings ready vs generating in the background.
 *
 * Inputs / Outputs:
 * - Receives `products`, `activeProductId`, `questionCountsByProduct`, `drawingElapsedById`,
 *   and handlers for pinning, reordering, quick-drawing, adding, and opening hotkeys.
 *
 * Partners Used:
 * - F13 Espresso (SVG thumbnails & draw status), ClickHouse (per-product question counts).
 */

import { ChevronUp, GripVertical, Keyboard, Loader2, Pin, Plus, Sparkles, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { logFunctionCall } from '../logger';
import { sanitizeSvgString } from '../services/svgSanitizer';
import type { Product, SupportedLang } from '../types/cohost';

interface ShowTrayProps {
  products: Product[];
  activeProductId: string;
  activeLang: SupportedLang;
  questionCountsByProduct: Record<string, number>;
  drawingElapsedById?: Record<string, number>;
  onPinProduct: (productId: string) => void;
  onQuickDrawProduct?: (product: Product) => void;
  onReorderProducts: (fromIndex: number, toIndex: number) => void;
  onOpenAddProduct: () => void;
  onOpenHotkeys: () => void;
}

/**
 * Render a sanitized SVG thumbnail via data URI (zero `innerHTML`).
 *
 * @param props - Raw SVG markup and accessible product name.
 * @returns Thumbnail box element.
 */
function SvgThumbnail({ svg, name }: { svg?: string; name: string }) {
  const dataUri = useMemo(() => {
    if (!svg) return null;
    const safe = sanitizeSvgString(svg);
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(safe)}`;
  }, [svg]);

  if (!dataUri) {
    return (
      <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-[10px] border border-dashed border-[#E4E7EC] bg-[#F6F7F9] font-mono-tabular text-[10px] text-[#5B6474] dark:border-[#232836] dark:bg-[#0B0D12] dark:text-[#8A91A3]">
        No SVG
      </div>
    );
  }
  return (
    <div className="h-12 w-12 shrink-0 overflow-hidden rounded-[10px] border border-[#E4E7EC] bg-white p-1 dark:border-[#232836]">
      <img
        src={dataUri}
        alt={`${name} vector diagram`}
        referrerPolicy="no-referrer"
        className="h-full w-full object-contain"
      />
    </div>
  );
}

/**
 * Render the docked 112 px Show Tray strip (desktop) and slide-up sheet (mobile).
 *
 * @param props - Product list, active product ID, question counts, and tray actions.
 * @returns Show Tray UI.
 */
export function ShowTray({
  products,
  activeProductId,
  activeLang,
  questionCountsByProduct,
  drawingElapsedById = {},
  onPinProduct,
  onQuickDrawProduct,
  onReorderProducts,
  onOpenAddProduct,
  onOpenHotkeys,
}: ShowTrayProps) {
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [mobileSheetOpen, setMobileSheetOpen] = useState(false);

  const renderCards = (isSheet: boolean) => (
    <div
      className={
        isSheet
          ? 'grid grid-cols-1 gap-2.5 sm:grid-cols-2'
          : 'flex items-center gap-2.5 overflow-x-auto pb-0.5'
      }
    >
      {products.map((prod, idx) => {
        const isPinned = prod.id === activeProductId;
        const svgs = prod?.svgs && typeof prod.svgs === 'object' ? prod.svgs : {};
        const svg = svgs[activeLang] || svgs.en || Object.values(svgs)[0];
        const status =
          prod.drawStatus === 'drawing'
            ? 'drawing'
            : prod.drawStatus === 'failed'
              ? 'failed'
              : svg
                ? 'ready'
                : 'none';
        const qCount = questionCountsByProduct[prod.id] ?? 0;
        const drawSec = drawingElapsedById[prod.id];

        return (
          <div
            key={prod.id}
            data-testid={`tray-card-${prod.id}`}
            draggable={!isSheet}
            onDragStart={() => setDragIndex(idx)}
            onDragOver={(e) => e.preventDefault()}
            onDrop={() => {
              if (dragIndex !== null && dragIndex !== idx) {
                logFunctionCall('ShowTray.reorder', { from: dragIndex, to: idx });
                onReorderProducts(dragIndex, idx);
              }
              setDragIndex(null);
            }}
            onDragEnd={() => setDragIndex(null)}
            className={`flex shrink-0 items-center gap-2 rounded-[12px] border px-2.5 py-2 ${
              isSheet ? 'w-full' : 'w-[240px]'
            } ${
              isPinned
                ? 'border-[#14B8A6] bg-[#14B8A6]/10 cohost-active-glow'
                : 'border-[#E4E7EC] bg-[#F6F7F9]/80 hover:border-[#14B8A6]/50 dark:border-[#232836] dark:bg-[#181C25]/80 dark:hover:border-[#14B8A6]/50'
            }`}
          >
            {!isSheet && (
              <GripVertical
                className="h-3.5 w-3.5 shrink-0 cursor-grab text-[#8A91A3]/60"
                strokeWidth={1.75}
                aria-hidden="true"
              />
            )}

            <SvgThumbnail svg={svg} name={prod.name} />

            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1">
                <span className="font-mono-tabular shrink-0 text-[10px] font-medium text-[#5B6474] dark:text-[#8A91A3]">
                  {idx + 1}
                </span>
                <p
                  className="truncate text-[12px] font-semibold text-[#0F1218] dark:text-[#E8EAF0]"
                  title={prod.name}
                >
                  {prod.name}
                </p>
              </div>

              <div className="mt-0.5 flex items-center gap-1.5 whitespace-nowrap text-[11px]">
                <span className="font-mono-tabular font-semibold text-[#F5B544]">
                  {prod.price}
                </span>
                <span className="text-[#8A91A3]/50" aria-hidden="true">·</span>
                <span className="font-mono-tabular text-[#5B6474] dark:text-[#8A91A3]">
                  {qCount} Q
                </span>
              </div>

              <div className="mt-1 flex items-center gap-1.5 text-[10px]">
                {status === 'drawing' ? (
                  <span className="inline-flex items-center gap-1 font-mono-tabular text-[#F5B544]">
                    <Loader2 className="h-2.5 w-2.5 animate-spin" aria-hidden="true" />
                    <span>Drawing…{typeof drawSec === 'number' ? ` ${drawSec}s` : ''}</span>
                  </span>
                ) : status === 'ready' ? (
                  <span className="inline-flex items-center gap-1 text-[#14B8A6]">
                    <span className="h-1.5 w-1.5 rounded-full bg-[#14B8A6]" aria-hidden="true" />
                    <span>Ready</span>
                  </span>
                ) : status === 'failed' ? (
                  <span className="inline-flex items-center gap-1 text-[#EF4444]">
                    <span className="h-1.5 w-1.5 rounded-full bg-[#EF4444]" aria-hidden="true" />
                    <span>Failed</span>
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-[#5B6474] dark:text-[#8A91A3]">
                    <span className="h-1.5 w-1.5 rounded-full bg-[#8A91A3]" aria-hidden="true" />
                    <span>No drawing</span>
                  </span>
                )}
              </div>
            </div>

            <div className="flex shrink-0 flex-col gap-1">
              <button
                type="button"
                data-testid={`pin-product-${prod.id}`}
                aria-pressed={isPinned}
                title={`Pin ${prod.name} (Alt+${idx + 1})`}
                onClick={() => {
                  onPinProduct(prod.id);
                  if (isSheet) setMobileSheetOpen(false);
                }}
                className={`inline-flex h-7 items-center justify-center gap-1 rounded-[8px] px-2 text-[11px] font-semibold cursor-pointer ${
                  isPinned
                    ? 'bg-[#14B8A6] text-[#0B0D12]'
                    : 'border border-[#E4E7EC] bg-white text-[#0F1218] hover:border-[#14B8A6] dark:border-[#232836] dark:bg-[#12151C] dark:text-[#E8EAF0]'
                }`}
              >
                <Pin className="h-3 w-3 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <span>{isPinned ? 'On' : 'Pin'}</span>
              </button>

              {(status === 'none' || status === 'failed') && onQuickDrawProduct && (
                <button
                  type="button"
                  onClick={() => onQuickDrawProduct(prod)}
                  title={`Draw ${prod.name} with F13`}
                  className="inline-flex h-6 items-center justify-center gap-0.5 rounded-[7px] border border-[#14B8A6]/40 bg-[#14B8A6]/12 px-1.5 text-[10px] font-semibold text-[#14B8A6] hover:bg-[#14B8A6]/20 cursor-pointer"
                >
                  <Sparkles className="h-2.5 w-2.5" aria-hidden="true" />
                  <span>Draw</span>
                </button>
              )}
            </div>
          </div>
        );
      })}

      {/* + Add Product Card */}
      <button
        type="button"
        data-testid="tray-add-product-btn"
        onClick={() => {
          onOpenAddProduct();
          if (isSheet) setMobileSheetOpen(false);
        }}
        className={`flex h-[68px] shrink-0 items-center justify-center gap-1.5 rounded-[12px] border border-dashed border-[#E4E7EC] bg-[#F6F7F9]/60 px-3 text-[12px] font-medium text-[#5B6474] hover:border-[#14B8A6] hover:text-[#14B8A6] dark:border-[#232836] dark:bg-[#0B0D12]/40 dark:text-[#8A91A3] dark:hover:border-[#14B8A6] dark:hover:text-[#14B8A6] cursor-pointer ${
          isSheet ? 'w-full' : 'w-[148px]'
        }`}
      >
        <Plus className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
        <span>Add product</span>
      </button>
    </div>
  );

  return (
    <>
      {/* Desktop Docked 112px Show Tray (>= 1100px) */}
      <section
        aria-label="Show tray product strip"
        data-testid="show-tray-desktop"
        className="cohost-panel hidden h-[112px] shrink-0 flex-col justify-between px-3.5 py-2 min-[1100px]:flex"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h2 className="font-display text-[12px] font-bold tracking-[-0.01em] text-[#0F1218] dark:text-[#E8EAF0]">
              Show Tray ({products.length})
            </h2>
            <span className="text-[11px] text-[#5B6474] dark:text-[#8A91A3]">
              Drag to reorder
            </span>
          </div>

          <div className="flex items-center gap-2.5 text-[11px] text-[#5B6474] dark:text-[#8A91A3]">
            <span className="hidden items-center gap-1 xl:inline-flex">
              <span className="cohost-kbd">1–9</span>
              <span>Parts</span>
            </span>
            <span className="hidden items-center gap-1 xl:inline-flex">
              <span className="cohost-kbd">P</span>
              <span>Photo</span>
            </span>
            <span className="hidden items-center gap-1 xl:inline-flex">
              <span className="cohost-kbd">B</span>
              <span>Build</span>
            </span>
            <span className="hidden items-center gap-1 xl:inline-flex">
              <span className="cohost-kbd">V</span>
              <span>Voice draw</span>
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="cohost-kbd">Space</span>
              <span>Overlay</span>
            </span>
            <button
              type="button"
              data-testid="tray-hotkeys-btn"
              onClick={onOpenHotkeys}
              className="inline-flex items-center gap-1 rounded-[8px] border border-[#E4E7EC] bg-[#F6F7F9] px-2 py-0.5 font-mono-tabular text-[11px] font-medium text-[#0F1218] hover:border-[#14B8A6] dark:border-[#232836] dark:bg-[#181C25] dark:text-[#E8EAF0] cursor-pointer"
            >
              <Keyboard className="h-3 w-3 text-[#14B8A6]" strokeWidth={1.75} aria-hidden="true" />
              <span>?</span>
            </button>
          </div>
        </div>

        {renderCards(false)}
      </section>

      {/* Mobile Slide-Up Bottom Sheet Trigger (< 1100px) */}
      <div className="min-[1100px]:hidden">
        <button
          type="button"
          data-testid="mobile-tray-trigger"
          onClick={() => setMobileSheetOpen(true)}
          className="cohost-panel flex h-12 w-full items-center justify-between px-4 text-[12px] font-semibold text-[#0F1218] dark:text-[#E8EAF0] cursor-pointer"
        >
          <span>Show Tray ({products.length} products)</span>
          <span className="inline-flex items-center gap-1 text-[#14B8A6]">
            <span>Open</span>
            <ChevronUp className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
          </span>
        </button>

        {mobileSheetOpen && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Show tray"
            className="fixed inset-0 z-50 flex items-end bg-black/60 backdrop-blur-xs"
            onClick={(e) => {
              if (e.target === e.currentTarget) setMobileSheetOpen(false);
            }}
          >
            <div className="max-h-[75vh] w-full overflow-y-auto rounded-t-[18px] border-t border-[#E4E7EC] bg-white p-4 pb-8 dark:border-[#232836] dark:bg-[#12151C]">
              <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-[#8A91A3]/35" />
              <div className="mb-3 flex items-center justify-between">
                <h2 className="font-display text-[15px] font-bold text-[#0F1218] dark:text-[#E8EAF0]">
                  Show Tray ({products.length})
                </h2>
                <button
                  type="button"
                  aria-label="Close show tray"
                  onClick={() => setMobileSheetOpen(false)}
                  className="flex h-8 w-8 items-center justify-center rounded-[10px] border border-[#E4E7EC] text-[#5B6474] dark:border-[#232836] dark:text-[#8A91A3] cursor-pointer"
                >
                  <X className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                </button>
              </div>
              {renderCards(true)}
            </div>
          </div>
        )}
      </div>
    </>
  );
}
