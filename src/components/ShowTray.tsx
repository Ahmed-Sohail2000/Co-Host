/**
 * Bottom Show Tray (Horizontal Drag-to-Reorder Strip on Desktop, Bottom Sheet on Mobile)
 *
 * Feature Overview:
 * Lists every catalog product as a compact horizontal card showing:
 * - Sanitized F13 SVG thumbnail preview
 * - Product name & price from seller facts
 * - Live ClickHouse question count for that product
 * - Overlay status indicator (`ready` / `drawing` / `failed` / `no overlay`)
 * - One-click **Pin** button (sends to `/api/state` and resets part chips)
 * - HTML5 drag-and-drop reordering across the strip
 * - **+ Add product** card opening the quick photo-to-F13-overlay flow
 * - Keyboard shortcut legend (`1–9` pin · `Space` show/hide · `Esc` hide · `Enter` send draft).
 * On viewports < 1100px, provides a tactile slide-up bottom sheet button so the
 * tray stays out of the way until tapped.
 *
 * Use Cases:
 * - Pinning and reordering show inventory mid-stream with mouse, touch, or keys `1–9`.
 */

import { ChevronUp, GripVertical, Loader2, Pin, Plus, X } from 'lucide-react';
import { useState } from 'react';
import { sanitizeSvgString } from '../services/svgSanitizer';
import type { Product, SupportedLang } from '../types/cohost';
import { logFunctionCall } from '../utils/logger';

interface ShowTrayProps {
  products: Product[];
  activeProductId: string;
  activeLang: SupportedLang;
  questionCountsByProduct: Record<string, number>;
  onPinProduct: (productId: string) => void;
  onReorderProducts: (fromIndex: number, toIndex: number) => void;
  onOpenAddProduct: () => void;
}

/**
 * Render a tiny safe SVG thumbnail using an inline data URI (no `innerHTML`).
 */
function SvgThumbnail({ svg, name }: { svg?: string; name: string }) {
  if (!svg) {
    return (
      <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-black/40 text-[10px] font-semibold text-slate-500">
        SVG
      </div>
    );
  }
  const safe = sanitizeSvgString(svg);
  const dataUri = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(safe)}`;
  return (
    <div className="h-12 w-12 shrink-0 overflow-hidden rounded-xl border border-white/10 bg-white p-1">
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
 * Render the drag-to-reorder Show Tray strip (desktop) and slide-up sheet (mobile).
 *
 * @param props - Product list, pinned product ID, question counts, and reorder/pin handlers.
 * @returns Show Tray UI.
 */
export function ShowTray({
  products,
  activeProductId,
  activeLang,
  questionCountsByProduct,
  onPinProduct,
  onReorderProducts,
  onOpenAddProduct,
}: ShowTrayProps) {
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [mobileSheetOpen, setMobileSheetOpen] = useState(false);

  const renderCards = (isSheet: boolean) => (
    <div
      className={
        isSheet
          ? 'grid grid-cols-1 gap-2.5 sm:grid-cols-2'
          : 'flex items-stretch gap-2.5 overflow-x-auto pb-1'
      }
    >
      {products.map((prod, idx) => {
        const isPinned = prod.id === activeProductId;
        const svg = prod.svgs[activeLang] || prod.svgs.en || Object.values(prod.svgs)[0];
        const status =
          prod.drawStatus === 'drawing'
            ? 'drawing'
            : prod.drawStatus === 'failed'
              ? 'failed'
              : svg
                ? 'ready'
                : 'none';
        const qCount = questionCountsByProduct[prod.id] ?? 0;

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
            className={`flex shrink-0 items-center gap-2.5 rounded-2xl border p-2.5 transition-colors ${
              isSheet ? 'w-full' : 'w-[298px]'
            } ${
              isPinned
                ? 'border-[#19E3C4]/60 bg-[#19E3C4]/10'
                : 'border-white/10 bg-white/[0.03] hover:border-white/20'
            }`}
          >
            {!isSheet && (
              <GripVertical
                className="h-4 w-4 shrink-0 cursor-grab text-slate-600"
                aria-hidden="true"
              />
            )}

            <SvgThumbnail svg={svg} name={prod.name} />

            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <span className="font-mono-tabular shrink-0 text-[10px] font-bold text-slate-500">
                  {idx + 1}
                </span>
                <p className="truncate text-xs font-bold text-white" title={prod.name}>
                  {prod.name}
                </p>
              </div>

              <div className="mt-1 flex items-center gap-1.5 whitespace-nowrap text-[11px]">
                <span className="font-mono-tabular font-semibold text-[#19E3C4]">{prod.price}</span>
                <span aria-hidden="true" className="text-slate-600">·</span>
                <span className="font-mono-tabular text-slate-400">{qCount} Q</span>
                <span aria-hidden="true" className="text-slate-600">·</span>
                {status === 'drawing' ? (
                  <span className="inline-flex items-center gap-1 text-[#FFB020]">
                    <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                    <span>Drawing</span>
                  </span>
                ) : status === 'ready' ? (
                  <span className="text-emerald-400">Ready</span>
                ) : status === 'failed' ? (
                  <span className="text-[#FF4D5E]">Failed</span>
                ) : (
                  <span className="text-slate-500">No SVG</span>
                )}
              </div>
            </div>

            <button
              type="button"
              data-testid={`pin-product-${prod.id}`}
              aria-pressed={isPinned}
              onClick={() => {
                onPinProduct(prod.id);
                if (isSheet) setMobileSheetOpen(false);
              }}
              className={`inline-flex min-h-[34px] shrink-0 items-center gap-1 rounded-xl px-2.5 text-xs font-bold transition-colors cursor-pointer ${
                isPinned
                  ? 'bg-[#19E3C4] text-slate-950'
                  : 'border border-white/15 bg-white/5 text-white hover:bg-white/15'
              }`}
            >
              <Pin className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span>{isPinned ? 'Pinned' : 'Pin'}</span>
            </button>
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
        className={`flex min-h-[68px] shrink-0 items-center justify-center gap-2 rounded-2xl border border-dashed border-white/20 bg-white/[0.02] px-4 text-xs font-semibold text-slate-300 transition-colors hover:border-[#19E3C4]/60 hover:bg-[#19E3C4]/5 hover:text-[#19E3C4] cursor-pointer ${
          isSheet ? 'w-full' : 'w-[170px]'
        }`}
      >
        <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span>Add product</span>
      </button>
    </div>
  );

  return (
    <>
      {/* Desktop Horizontal Show Tray (>= 1100px) */}
      <section
        aria-label="Show tray product strip"
        data-testid="show-tray-desktop"
        className="cohost-glass hidden px-3.5 py-3 min-[1100px]:block"
      >
        <div className="mb-2 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h2 className="font-display text-xs font-bold text-white">
              Show Tray ({products.length})
            </h2>
            <span className="text-[11px] text-slate-400">Drag cards to reorder</span>
          </div>
          <div className="flex items-center gap-3 font-mono-tabular text-[11px] text-slate-400">
            <span>1–9 Pin</span>
            <span>Space Show/Hide</span>
            <span>Esc Hide</span>
            <span>Enter Send</span>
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
          className="cohost-glass flex min-h-[48px] w-full items-center justify-between px-4 py-2.5 text-xs font-bold text-white cursor-pointer"
        >
          <span>Shop Tray ({products.length} products)</span>
          <span className="inline-flex items-center gap-1 text-[#19E3C4]">
            <span>Open</span>
            <ChevronUp className="h-4 w-4" aria-hidden="true" />
          </span>
        </button>

        {mobileSheetOpen && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Shop tray"
            className="fixed inset-0 z-50 flex items-end bg-black/65 backdrop-blur-sm"
            onClick={(e) => {
              if (e.target === e.currentTarget) setMobileSheetOpen(false);
            }}
          >
            <div className="max-h-[75vh] w-full overflow-y-auto rounded-t-3xl border-t border-white/15 bg-[#0D1018] p-4 pb-8 shadow-2xl">
              <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-white/20" />
              <div className="mb-3 flex items-center justify-between">
                <h2 className="font-display text-base font-bold text-white">
                  Show Tray ({products.length})
                </h2>
                <button
                  type="button"
                  aria-label="Close show tray"
                  onClick={() => setMobileSheetOpen(false)}
                  className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/10 text-slate-200 cursor-pointer"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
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
