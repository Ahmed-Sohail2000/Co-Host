/**
 * Bottom Show Tray for Co-Host Studio (`src/components/ShowTray.tsx`)
 *
 * Feature Overview:
 * Compact horizontal product strip at the bottom of the Live screen on both
 * desktop (with left/right scroll arrow buttons when overflowing) and mobile
 * (swipeable horizontal strip with `>= 44 px` touch targets):
 * - Compact product cards showing thumbnail, slot number, truncated name, and
 *   price, with status + Pin/Draw actions appearing cleanly on hover/focus or
 *   when pinned.
 * - Drag cards on desktop to reorder live show sequence.
 * - `"+ Add product"` card and compact hotkey strip (`?`).
 *
 * Live Show Use Cases:
 * - Switching the pinned product mid-stream with one tap or `Alt+1–9`.
 * - Scrolling smoothly across large catalogs with left/right arrows or swipe.
 *
 * Inputs / Outputs:
 * - Receives `products`, `activeProductId`, `activeLang`, `questionCountsByProduct`,
 *   `drawingElapsedById`, and pin/draw/reorder/add/hotkeys handlers.
 *
 * Partners Used:
 * - F13 Espresso (SVG thumbnails & draw state), ClickHouse (per-product counts).
 */

import {
  ChevronLeft,
  ChevronRight,
  GripVertical,
  Keyboard,
  Loader2,
  Pin,
  Plus,
  Sparkles,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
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
      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[9px] border border-dashed border-[#E4E7EC] bg-[#F6F7F9] font-mono-tabular text-[9px] text-[#5B6474] dark:border-[#232836] dark:bg-[#0B0D12] dark:text-[#8A91A3]">
        No SVG
      </div>
    );
  }
  return (
    <div className="h-11 w-11 shrink-0 overflow-hidden rounded-[9px] border border-[#E4E7EC] bg-white p-1 dark:border-[#232836]">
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
 * Render the compact horizontal Show Tray strip with desktop scroll arrows
 * and touch-swipeable horizontal scrolling on mobile.
 *
 * @param props - Product list, active product ID, question counts, and tray actions.
 * @returns Show Tray `<section>`.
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
  const stripRef = useRef<HTMLDivElement | null>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const updateScrollArrows = () => {
    const el = stripRef.current;
    if (!el) return;
    setCanScrollLeft(el.scrollLeft > 4);
    setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
  };

  useEffect(() => {
    updateScrollArrows();
    window.addEventListener('resize', updateScrollArrows);
    return () => window.removeEventListener('resize', updateScrollArrows);
  }, [products.length]);

  const scrollStrip = (dir: -1 | 1) => {
    const el = stripRef.current;
    if (!el) return;
    el.scrollBy({ left: dir * 240, behavior: 'smooth' });
  };

  return (
    <section
      aria-label="Show tray product strip"
      data-testid="show-tray-desktop"
      className="cohost-panel flex shrink-0 flex-col justify-between px-3 py-2 min-[1100px]:h-[104px]"
    >
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h2 className="font-display text-[12px] font-bold tracking-[-0.01em] text-[#0F1218] dark:text-[#E8EAF0]">
            Show Tray ({products.length})
          </h2>
          <span className="hidden text-[11px] text-[#5B6474] sm:inline dark:text-[#8A91A3]">
            Drag to reorder
          </span>
        </div>

        <div className="flex items-center gap-2 text-[11px] text-[#5B6474] dark:text-[#8A91A3]">
          <span className="hidden items-center gap-1 xl:inline-flex">
            <span className="cohost-kbd">1–9</span>
            <span>Parts</span>
          </span>
          <span className="hidden items-center gap-1 xl:inline-flex">
            <span className="cohost-kbd">D</span>
            <span>Detach</span>
          </span>
          <span className="hidden items-center gap-1 xl:inline-flex">
            <span className="cohost-kbd">P</span>
            <span>Photo</span>
          </span>
          <span className="hidden items-center gap-1 xl:inline-flex">
            <span className="cohost-kbd">R</span>
            <span>Reset</span>
          </span>
          <button
            type="button"
            data-testid="tray-hotkeys-btn"
            onClick={onOpenHotkeys}
            className="hidden items-center gap-1 rounded-[8px] border border-[#E4E7EC] bg-[#F6F7F9] px-2 py-0.5 font-mono-tabular text-[11px] font-medium text-[#0F1218] hover:border-[#14B8A6] sm:inline-flex dark:border-[#232836] dark:bg-[#181C25] dark:text-[#E8EAF0] cursor-pointer"
          >
            <Keyboard className="h-3 w-3 text-[#14B8A6]" strokeWidth={1.75} aria-hidden="true" />
            <span>?</span>
          </button>
        </div>
      </div>

      {/* Horizontal Strip with Desktop Left/Right Scroll Arrows */}
      <div className="relative flex items-center gap-1.5">
        {canScrollLeft && (
          <button
            type="button"
            aria-label="Scroll show tray left"
            onClick={() => scrollStrip(-1)}
            className="hidden h-10 w-7 shrink-0 items-center justify-center rounded-[8px] border border-[#E4E7EC] bg-white text-[#0F1218] hover:border-[#14B8A6] md:flex dark:border-[#232836] dark:bg-[#181C25] dark:text-[#E8EAF0] cursor-pointer"
          >
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          </button>
        )}

        <div
          ref={stripRef}
          onScroll={updateScrollArrows}
          className="flex flex-1 snap-x snap-mandatory items-center gap-2 overflow-x-auto pb-0.5"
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
                draggable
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
                onClick={() => onPinProduct(prod.id)}
                className={`group flex w-[212px] shrink-0 snap-start items-center gap-2 rounded-[11px] border px-2 py-1.5 cursor-pointer ${
                  isPinned
                    ? 'border-[#14B8A6] bg-[#14B8A6]/10 cohost-active-glow'
                    : 'border-[#E4E7EC] bg-[#F6F7F9]/80 hover:border-[#14B8A6]/50 dark:border-[#232836] dark:bg-[#181C25]/80 dark:hover:border-[#14B8A6]/50'
                }`}
              >
                <GripVertical
                  className="hidden h-3.5 w-3.5 shrink-0 cursor-grab text-[#8A91A3]/60 sm:block"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />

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

                  <div className="mt-0.5 flex items-center gap-1.5 text-[11px]">
                    <span className="font-mono-tabular font-semibold text-[#F5B544]">
                      {prod.price}
                    </span>
                    <span className="font-mono-tabular text-[10px] text-[#5B6474] dark:text-[#8A91A3]">
                      · {qCount} Q
                    </span>
                    {status === 'drawing' && (
                      <span className="inline-flex items-center gap-0.5 font-mono-tabular text-[10px] text-[#F5B544]">
                        <Loader2 className="h-2.5 w-2.5 animate-spin" aria-hidden="true" />
                        {typeof drawSec === 'number' ? `${drawSec}s` : ''}
                      </span>
                    )}
                  </div>
                </div>

                {/* Actions: always visible when pinned or on hover/focus */}
                <div
                  onClick={(e) => e.stopPropagation()}
                  className={`flex shrink-0 flex-col gap-1 transition-opacity ${
                    isPinned
                      ? 'opacity-100'
                      : 'opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100'
                  }`}
                >
                  <button
                    type="button"
                    data-testid={`pin-product-${prod.id}`}
                    aria-pressed={isPinned}
                    title={`Pin ${prod.name} (Alt+${idx + 1})`}
                    onClick={() => onPinProduct(prod.id)}
                    className={`inline-flex h-7 min-w-[44px] items-center justify-center gap-1 rounded-[7px] px-2 text-[10px] font-semibold cursor-pointer ${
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
                      className="inline-flex h-5 items-center justify-center gap-0.5 rounded-[6px] border border-[#14B8A6]/40 bg-[#14B8A6]/12 px-1.5 text-[9px] font-semibold text-[#14B8A6] hover:bg-[#14B8A6]/20 cursor-pointer"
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
            onClick={onOpenAddProduct}
            className="flex h-[58px] w-[132px] shrink-0 snap-start items-center justify-center gap-1.5 rounded-[11px] border border-dashed border-[#E4E7EC] bg-[#F6F7F9]/60 px-2.5 text-[12px] font-medium text-[#5B6474] hover:border-[#14B8A6] hover:text-[#14B8A6] dark:border-[#232836] dark:bg-[#0B0D12]/40 dark:text-[#8A91A3] dark:hover:border-[#14B8A6] dark:hover:text-[#14B8A6] cursor-pointer"
          >
            <Plus className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span>Add</span>
          </button>
        </div>

        {canScrollRight && (
          <button
            type="button"
            aria-label="Scroll show tray right"
            onClick={() => scrollStrip(1)}
            className="hidden h-10 w-7 shrink-0 items-center justify-center rounded-[8px] border border-[#E4E7EC] bg-white text-[#0F1218] hover:border-[#14B8A6] md:flex dark:border-[#232836] dark:bg-[#181C25] dark:text-[#E8EAF0] cursor-pointer"
          >
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
      </div>
    </section>
  );
}
