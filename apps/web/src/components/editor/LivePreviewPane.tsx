import { Maximize2, Shirt, X } from 'lucide-react';
import type { ChartRecord } from '@stitchgrid/core';
import { cn } from '@/lib/utils';
import { KnitwearStage } from './KnitwearStage';
import type { Garment } from './KnitwearSvg';

interface LivePreviewPaneProps {
  doc: ChartRecord;
  garment: Garment;
  onGarmentChange: (g: Garment) => void;
  onExpand: () => void;
  onHide: () => void;
  /** True while a stroke / shape is being dragged (preview is showing un-committed cells). */
  live?: boolean;
}

/** Docked live knit preview that updates in real time as the chart is edited (zoom + pan supported). */
export function LivePreviewPane({ doc, garment, onGarmentChange, onExpand, onHide, live }: LivePreviewPaneProps) {
  return (
    <aside className="flex w-[250px] shrink-0 flex-col border-l border-line bg-cream/75" aria-label="Live knit preview">
      <div className="flex items-center justify-between gap-1 border-b border-line bg-cream px-3 py-2">
        <span className="flex items-center gap-1.5 text-[11px] font-semibold tracking-[0.09em] text-teal uppercase">
          <Shirt className="h-3.5 w-3.5" /> Live preview
        </span>
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={onExpand}
            className="icon-btn h-7 w-7"
            title="Open large knit preview"
            aria-label="Open large knit preview"
          >
            <Maximize2 className="h-3.5 w-3.5" />
          </button>
          <button type="button" onClick={onHide} className="icon-btn h-7 w-7" title="Hide live preview" aria-label="Hide live preview">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <div className="border-b border-line bg-cream/60 px-3 py-2">
        <div className="flex rounded-lg bg-paper p-0.5" role="group" aria-label="Preview garment">
          {(['sweater', 'beanie'] as const).map((g) => (
            <button
              key={g}
              type="button"
              onClick={() => onGarmentChange(g)}
              aria-pressed={garment === g}
              className={cn(
                'flex-1 rounded-md px-2 py-1 text-[11px] font-semibold capitalize transition cursor-pointer',
                garment === g ? 'bg-ink text-cream shadow-[0_1.5px_0_#0a1517]' : 'text-ink-soft hover:text-ink',
              )}
            >
              {g}
            </button>
          ))}
        </div>
      </div>

      <div className="thin-scroll flex-1 overflow-y-auto p-3">
        {/* Starts zoomed in on the chest motif; zoom buttons / double-click / drag let you inspect the knit stitches */}
        <KnitwearStage doc={doc} garment={garment} quality="live" initialZoom={2.1} />

        <div className="mt-2.5 flex items-center justify-center gap-1.5 text-[10.5px] font-medium text-ink-soft">
          <span className="relative flex h-2 w-2">
            <span className={cn('absolute inline-flex h-full w-full rounded-full bg-teal/50', live && 'animate-ping')} />
            <span className="relative inline-flex h-2 w-2 rounded-full bg-teal" />
          </span>
          {live ? 'Painting live…' : `Live on your knitted ${garment}`}
        </div>

        <div className="mt-3 rounded-xl border border-line bg-white/60 p-2.5">
          <div className="text-[10px] font-semibold tracking-wide text-ink-soft uppercase">Real knit structure</div>
          <p className="mt-0.5 text-[11px] leading-relaxed text-ink-soft">
            Every square is knitted as a stockinette V-stitch; cuffs, hem and brim use rib-knit columns. Use <span className="font-semibold">+ / −</span>{' '}
            or double-click to zoom in, and drag to pan when zoomed.
          </p>
        </div>
      </div>
    </aside>
  );
}
