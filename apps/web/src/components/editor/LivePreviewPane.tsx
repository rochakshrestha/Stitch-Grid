import { Link } from '@tanstack/react-router';
import { Maximize2, Shirt, X } from 'lucide-react';
import type { ChartRecord, SweaterFrontStyle } from '@stitchgrid/core';
import { cn } from '@/lib/utils';
import { useKnitPreviewOptions } from '@/lib/knitOptions';
import { KNIT_PLACEMENT_OPTIONS, YARN_STYLE_LABELS, YARN_SWATCHES, type YarnStyle } from '@/lib/knitTile';
import { KnitwearStage } from './KnitwearStage';
import { GARMENT_OPTIONS, type Garment } from './KnitwearSvg';

interface LivePreviewPaneProps {
  doc: ChartRecord;
  garment: Garment;
  sweaterFront: SweaterFrontStyle;
  onGarmentChange: (g: Garment) => void;
  onSweaterFrontChange: (front: SweaterFrontStyle) => void;
  onExpand: () => void;
  onHide: () => void;
  /** True while a stroke / shape is being dragged (preview is showing un-committed cells). */
  live?: boolean;
}

/** Docked live knit preview that updates in real time as the chart is edited (zoom + pan supported). */
export function LivePreviewPane({
  doc,
  garment,
  sweaterFront,
  onGarmentChange,
  onSweaterFrontChange,
  onExpand,
  onHide,
  live,
}: LivePreviewPaneProps) {
  const [opts, updateOpts] = useKnitPreviewOptions();

  return (
    <aside className="flex w-[262px] shrink-0 flex-col border-l border-line bg-cream/75" aria-label="Live knit preview">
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
        <div className="grid grid-cols-2 gap-0.5 rounded-lg bg-paper p-0.5" role="group" aria-label="Preview garment">
          {GARMENT_OPTIONS.map(({ id: g, label }) => (
            <button
              key={g}
              type="button"
              onClick={() => onGarmentChange(g)}
              aria-pressed={garment === g}
              className={cn(
                'touch-manipulation rounded-md px-2 py-1.5 text-[11px] font-semibold transition active:scale-[0.98] cursor-pointer xl:py-1',
                garment === g ? 'bg-ink text-cream shadow-[0_1.5px_0_#0a1517]' : 'text-ink-soft hover:text-ink',
              )}
            >
              {label}
            </button>
          ))}
        </div>
        {garment === 'sweater' && (
          <div className="mt-1.5 grid grid-cols-2 gap-0.5 rounded-lg bg-paper p-0.5" role="group" aria-label="Sweater front style">
            {(['pullover', 'cardigan'] as SweaterFrontStyle[]).map((front) => (
              <button
                key={front}
                type="button"
                onClick={() => onSweaterFrontChange(front)}
                aria-pressed={sweaterFront === front}
                className={cn(
                  'touch-manipulation rounded-md px-2 py-1 text-[10.5px] font-semibold transition active:scale-[0.98] cursor-pointer',
                  sweaterFront === front ? 'bg-teal text-white' : 'text-ink-soft hover:text-ink',
                )}
              >
                {front === 'pullover' ? 'Pullover' : 'Cardigan'}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="thin-scroll flex-1 overflow-y-auto p-3 [-webkit-overflow-scrolling:touch]">
        <KnitwearStage
          doc={doc}
          garment={garment}
          frontStyle={sweaterFront}
          quality="live"
          yarnStyle={opts.yarnStyle}
          baseYarn={opts.baseYarn}
          placement={opts.placement}
          initialZoom={1.7}
        />

        <div className="mt-2.5 flex items-center justify-center gap-1.5 text-[10.5px] font-medium text-ink-soft">
          <span className="relative flex h-2 w-2">
            <span className={cn('absolute inline-flex h-full w-full rounded-full bg-teal/50', live && 'animate-ping')} />
            <span className="relative inline-flex h-2 w-2 rounded-full bg-teal" />
          </span>
          {live
            ? 'Painting live…'
            : `Live on your knitted ${garment === 'sweater' && sweaterFront === 'cardigan' ? 'cardigan' : garment}`}
        </div>

        <Link
          to="/garment/$chartId"
          params={{ chartId: doc.id }}
          className="btn btn-outline mt-2.5 w-full px-2.5 py-1.5 text-[11.5px]"
        >
          <Shirt className="h-3.5 w-3.5 text-teal" />
          Fit &amp; place in Garment Studio
        </Link>

        {/* Yarn Texture */}
        <div className="mt-3 space-y-2.5 rounded-xl border border-line bg-white/65 p-2.5">
          <div>
            <div className="mb-1 text-[9.5px] font-semibold tracking-[0.09em] text-ink-soft uppercase">Yarn texture</div>
            <div className="flex rounded-lg bg-paper p-0.5" role="group" aria-label="Yarn texture">
              {(['merino', 'chunky', 'mohair'] as YarnStyle[]).map((y) => (
                <button
                  key={y}
                  type="button"
                  onClick={() => updateOpts({ yarnStyle: y })}
                  aria-pressed={opts.yarnStyle === y}
                  title={YARN_STYLE_LABELS[y].desc}
                  className={cn(
                    'flex-1 touch-manipulation rounded-md px-1.5 py-1.5 text-[10.5px] font-semibold transition active:scale-[0.98] cursor-pointer xl:py-1',
                    opts.yarnStyle === y ? 'bg-ink text-cream' : 'text-ink-soft hover:text-ink',
                  )}
                >
                  {YARN_STYLE_LABELS[y].label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="mb-1 text-[9.5px] font-semibold tracking-[0.09em] text-ink-soft uppercase">Placement</div>
            <div className="grid grid-cols-3 gap-0.5 rounded-lg bg-paper p-0.5" role="group" aria-label="Pattern placement">
              {KNIT_PLACEMENT_OPTIONS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => updateOpts({ placement: p.id })}
                  aria-pressed={opts.placement === p.id}
                  title={p.desc}
                  className={cn(
                    'touch-manipulation rounded-md px-1.5 py-1.5 text-[10.5px] font-semibold transition active:scale-[0.98] cursor-pointer xl:py-1',
                    opts.placement === p.id ? 'bg-ink text-cream' : 'text-ink-soft hover:text-ink',
                  )}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="mb-1.5 text-[9.5px] font-semibold tracking-[0.09em] text-ink-soft uppercase">Base wool</div>
            <div className="flex items-center justify-between gap-1">
              {YARN_SWATCHES.map((sw) => (
                <button
                  key={sw.id}
                  type="button"
                  onClick={() => updateOpts({ baseYarn: sw.hex })}
                  aria-label={sw.label}
                  aria-pressed={opts.baseYarn.toLowerCase() === sw.hex.toLowerCase()}
                  title={sw.label}
                  className={cn(
                    'h-7 w-7 touch-manipulation rounded-full border transition active:scale-95 cursor-pointer xl:h-6 xl:w-6',
                    opts.baseYarn.toLowerCase() === sw.hex.toLowerCase()
                      ? 'scale-110 border-ink ring-2 ring-teal/40'
                      : 'border-ink/20 hover:scale-105',
                  )}
                  style={{ backgroundColor: sw.hex }}
                />
              ))}
            </div>
          </div>
        </div>

        <p className="mt-2.5 text-[10.5px] leading-relaxed text-ink-soft">
          Interlocking twisted wool V-stitches with ribbed trims. Use <span className="font-semibold">+ / −</span> or double-click to
          zoom into the yarn plies.
        </p>
      </div>
    </aside>
  );
}
