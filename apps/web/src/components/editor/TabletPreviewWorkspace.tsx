import { useRef, useState } from 'react';
import { Download, Shirt, SlidersHorizontal, X } from 'lucide-react';
import type { ChartRecord, SweaterFrontStyle } from '@stitchgrid/core';
import { cn } from '@/lib/utils';
import { useKnitPreviewOptions } from '@/lib/knitOptions';
import { KNIT_PLACEMENT_OPTIONS, YARN_STYLE_LABELS, YARN_SWATCHES, type YarnStyle } from '@/lib/knitTile';
import { KnitwearStage } from './KnitwearStage';
import { GARMENT_OPTIONS, type Garment } from './KnitwearSvg';

interface TabletPreviewWorkspaceProps {
  doc: ChartRecord;
  garment: Garment;
  sweaterFront: SweaterFrontStyle;
  onGarmentChange: (g: Garment) => void;
  onSweaterFrontChange: (front: SweaterFrontStyle) => void;
}

/**
 * Tablet-width full-bleed preview workspace, mirroring the Chart / Knitting Mode / Preview
 * mode switcher pattern: knitwear stage fills the body, garment dock floats at the bottom,
 * and preview options expand inline over the stage instead of opening a modal.
 */
export function TabletPreviewWorkspace({
  doc,
  garment,
  sweaterFront,
  onGarmentChange,
  onSweaterFrontChange,
}: TabletPreviewWorkspaceProps) {
  const [opts, updateOpts] = useKnitPreviewOptions();
  const [optionsOpen, setOptionsOpen] = useState(false);
  const svgRef = useRef<SVGSVGElement | null>(null);

  const slug = doc.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'chart';

  function downloadSvg() {
    const svg = svgRef.current;
    if (!svg) return;
    const clone = svg.cloneNode(true) as SVGSVGElement;
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    const blob = new Blob([new XMLSerializer().serializeToString(clone)], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${slug}-${garment === 'sweater' && sweaterFront === 'cardigan' ? 'cardigan' : garment}-${opts.yarnStyle}-knit-preview.svg`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <section aria-label="Tablet knit preview workspace" className="relative flex min-h-0 flex-1 flex-col overflow-hidden bg-[#eef0f3]">
      <div className="thin-scroll flex min-h-0 flex-1 items-center justify-center overflow-auto p-3 pb-24 sm:p-5">
        <div className="w-full max-w-[720px]">
          <KnitwearStage
            svgRef={svgRef}
            doc={doc}
            garment={garment}
            frontStyle={sweaterFront}
            quality="modal"
            yarnStyle={opts.yarnStyle}
            baseYarn={opts.baseYarn}
            placement={opts.placement}
            initialZoom={1.08}
          />
        </div>
      </div>

      {optionsOpen && (
        <div
          id="tablet-preview-options"
          className="absolute inset-x-3 bottom-24 z-10 mx-auto max-w-[620px] rounded-2xl border border-line-strong bg-cream/97 p-3.5 shadow-pop backdrop-blur"
        >
          <div className="mb-3 flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-[11px] font-semibold tracking-[0.09em] text-teal uppercase">
              <SlidersHorizontal className="h-3.5 w-3.5" /> Preview options
            </span>
            <button
              type="button"
              onClick={() => setOptionsOpen(false)}
              className="inline-flex h-9 w-9 touch-manipulation items-center justify-center rounded-xl text-ink-soft transition hover:bg-ink/7 hover:text-ink active:scale-95 cursor-pointer"
              aria-label="Close preview options"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <div className="mb-1.5 text-[10px] font-semibold tracking-[0.09em] text-ink-soft uppercase">Yarn texture</div>
              <div className="flex rounded-xl bg-paper p-0.5 ring-1 ring-line" role="group" aria-label="Yarn texture">
                {(['merino', 'chunky', 'mohair'] as YarnStyle[]).map((y) => (
                  <button
                    key={y}
                    type="button"
                    onClick={() => updateOpts({ yarnStyle: y })}
                    aria-pressed={opts.yarnStyle === y}
                    title={YARN_STYLE_LABELS[y].desc}
                    className={cn(
                      'min-h-10 flex-1 touch-manipulation rounded-lg px-2 py-2 text-[11px] font-semibold transition active:scale-[0.98] cursor-pointer',
                      opts.yarnStyle === y ? 'bg-ink text-cream' : 'text-ink-soft hover:text-ink',
                    )}
                  >
                    {YARN_STYLE_LABELS[y].label}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <div className="mb-1.5 text-[10px] font-semibold tracking-[0.09em] text-ink-soft uppercase">Base wool</div>
              <div className="flex min-h-10 items-center gap-2 rounded-xl bg-paper px-2 ring-1 ring-line">
                {YARN_SWATCHES.map((sw) => (
                  <button
                    key={sw.id}
                    type="button"
                    onClick={() => updateOpts({ baseYarn: sw.hex })}
                    aria-label={sw.label}
                    aria-pressed={opts.baseYarn.toLowerCase() === sw.hex.toLowerCase()}
                    title={sw.label}
                    className={cn(
                      'h-8 w-8 touch-manipulation rounded-full border transition active:scale-95 cursor-pointer',
                      opts.baseYarn.toLowerCase() === sw.hex.toLowerCase()
                        ? 'scale-110 border-ink ring-2 ring-teal/40'
                        : 'border-ink/20 hover:scale-105',
                    )}
                    style={{ backgroundColor: sw.hex }}
                  />
                ))}
              </div>
            </div>
            <div className="sm:col-span-2">
              <div className="mb-1.5 text-[10px] font-semibold tracking-[0.09em] text-ink-soft uppercase">Layout</div>
              <div className="grid grid-cols-3 gap-1 rounded-xl bg-paper p-1 ring-1 ring-line" role="group" aria-label="Pattern placement">
                {KNIT_PLACEMENT_OPTIONS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => updateOpts({ placement: p.id })}
                    aria-pressed={opts.placement === p.id}
                    title={p.desc}
                    className={cn(
                      'min-h-10 touch-manipulation rounded-lg px-2 py-1.5 text-[11px] font-semibold transition active:scale-[0.98] cursor-pointer',
                      opts.placement === p.id ? 'bg-ink text-cream' : 'text-ink-soft hover:bg-white hover:text-ink',
                    )}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      <div
        className="pointer-events-none absolute inset-x-0 bottom-0 z-20 flex justify-center px-3 pb-[max(1rem,env(safe-area-inset-bottom))]"
      >
        <div className="pointer-events-auto flex max-w-full items-center gap-0.5 overflow-x-auto rounded-2xl border border-line-strong bg-white/95 p-1.5 shadow-pop backdrop-blur">
          <div className="flex items-center gap-0.5" role="group" aria-label="Preview garment">
            {GARMENT_OPTIONS.map(({ id, label }) => (
              <button
                key={id}
                type="button"
                onClick={() => onGarmentChange(id)}
                aria-pressed={garment === id}
                className={cn(
                  'h-11 shrink-0 touch-manipulation rounded-xl px-3 text-xs font-semibold transition active:scale-[0.98] cursor-pointer',
                  garment === id ? 'bg-ink text-cream shadow-[0_2px_0_#0a1517]' : 'text-ink-soft hover:bg-paper hover:text-ink',
                )}
              >
                {label}
              </button>
            ))}
          </div>
          {garment === 'sweater' && (
            <>
              <span className="mx-1 hidden h-6 w-px shrink-0 bg-line sm:block" aria-hidden="true" />
              <div className="flex items-center gap-0.5" role="group" aria-label="Sweater front style">
                {(['pullover', 'cardigan'] as SweaterFrontStyle[]).map((front) => (
                  <button
                    key={front}
                    type="button"
                    onClick={() => onSweaterFrontChange(front)}
                    aria-pressed={sweaterFront === front}
                    className={cn(
                      'h-11 shrink-0 touch-manipulation rounded-xl px-3 text-xs font-semibold transition active:scale-[0.98] cursor-pointer',
                      sweaterFront === front ? 'bg-teal text-white shadow-[0_2px_0_#164f4a]' : 'text-ink-soft hover:bg-paper hover:text-ink',
                    )}
                  >
                    {front === 'pullover' ? 'Pullover' : 'Cardigan'}
                  </button>
                ))}
              </div>
            </>
          )}
          <span className="mx-1 hidden h-6 w-px shrink-0 bg-line sm:block" aria-hidden="true" />
          <button
            type="button"
            onClick={() => setOptionsOpen((v) => !v)}
            aria-expanded={optionsOpen}
            aria-controls="tablet-preview-options"
            className={cn(
              'inline-flex h-11 shrink-0 touch-manipulation items-center gap-1.5 rounded-xl px-3 text-xs font-semibold transition active:scale-[0.98] cursor-pointer',
              optionsOpen ? 'bg-ink text-cream' : 'text-ink-soft hover:bg-paper hover:text-ink',
            )}
          >
            {optionsOpen ? <X className="h-4 w-4" /> : <SlidersHorizontal className="h-4 w-4" />}
            Options
          </button>
          <button
            type="button"
            onClick={downloadSvg}
            className="inline-flex h-11 w-11 shrink-0 touch-manipulation items-center justify-center rounded-xl text-ink-soft transition hover:bg-paper hover:text-ink active:scale-95 cursor-pointer"
            aria-label="Download mockup SVG"
            title="Download mockup SVG"
          >
            <Download className="h-4 w-4" />
          </button>
        </div>
      </div>
    </section>
  );
}
