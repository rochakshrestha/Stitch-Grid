import { useEffect, useRef } from 'react';
import { Link } from '@tanstack/react-router';
import { Download, Shirt, X } from 'lucide-react';
import type { ChartRecord, SweaterFrontStyle } from '@stitchgrid/core';
import { cn } from '@/lib/utils';
import { useKnitPreviewOptions } from '@/lib/knitOptions';
import { KNIT_PLACEMENT_OPTIONS, YARN_STYLE_LABELS, YARN_SWATCHES, type YarnStyle } from '@/lib/knitTile';
import { KnitwearStage } from './KnitwearStage';
import { GARMENT_OPTIONS, type Garment } from './KnitwearSvg';

interface KnitPreviewModalProps {
  open: boolean;
  onClose: () => void;
  doc: ChartRecord;
  garment: Garment;
  sweaterFront: SweaterFrontStyle;
  onGarmentChange: (g: Garment) => void;
  onSweaterFrontChange: (front: SweaterFrontStyle) => void;
}

/** Full-size photorealistic knit mockup preview with yarn texture, placement, and wool colorway controls. */
export function KnitPreviewModal({
  open,
  onClose,
  doc,
  garment,
  sweaterFront,
  onGarmentChange,
  onSweaterFrontChange,
}: KnitPreviewModalProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [opts, updateOpts] = useKnitPreviewOptions();

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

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
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5">
      <div className="absolute inset-0 bg-ink/45 backdrop-blur-sm" onClick={onClose} />
      <div
        className="animate-pop relative flex max-h-[94vh] w-full max-w-4xl flex-col overflow-hidden rounded-3xl border border-line bg-cream shadow-pop"
        role="dialog"
        aria-label="Knit preview"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-3.5">
          <div>
            <div className="flex items-center gap-2 text-[11px] font-semibold tracking-[0.1em] text-teal uppercase">
              <Shirt className="h-3.5 w-3.5" /> Knit preview
            </div>
            <h2 className="mt-0.5 font-display text-xl font-semibold">See “{doc.title}” knitted up</h2>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex rounded-xl bg-paper p-1" role="group" aria-label="Preview garment">
              {GARMENT_OPTIONS.map(({ id: g, label }) => (
                <button
                  key={g}
                  type="button"
                  onClick={() => onGarmentChange(g)}
                  aria-pressed={garment === g}
                  className={cn(
                    'rounded-lg px-3 py-1.5 text-xs font-semibold transition cursor-pointer',
                    garment === g ? 'bg-ink text-cream shadow-[0_2px_0_#0a1517]' : 'text-ink-soft hover:text-ink',
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
            {garment === 'sweater' && (
              <div className="flex rounded-xl bg-paper p-1" role="group" aria-label="Sweater front style">
                {(['pullover', 'cardigan'] as SweaterFrontStyle[]).map((front) => (
                  <button
                    key={front}
                    type="button"
                    onClick={() => onSweaterFrontChange(front)}
                    aria-pressed={sweaterFront === front}
                    className={cn(
                      'rounded-lg px-2.5 py-1.5 text-xs font-semibold transition cursor-pointer',
                      sweaterFront === front ? 'bg-teal text-white' : 'text-ink-soft hover:text-ink',
                    )}
                  >
                    {front === 'pullover' ? 'Pullover' : 'Cardigan'}
                  </button>
                ))}
              </div>
            )}
            <button type="button" onClick={onClose} className="icon-btn" aria-label="Close knit preview">
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line bg-paper/45 px-5 py-2.5">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-1.5">
              <span className="text-[10px] font-semibold tracking-wider text-ink-soft uppercase">Yarn</span>
              <div className="flex rounded-lg bg-paper p-0.5 ring-1 ring-line">
                {(['merino', 'chunky', 'mohair'] as YarnStyle[]).map((y) => (
                  <button
                    key={y}
                    type="button"
                    onClick={() => updateOpts({ yarnStyle: y })}
                    aria-pressed={opts.yarnStyle === y}
                    title={YARN_STYLE_LABELS[y].desc}
                    className={cn(
                      'rounded-md px-2.5 py-1 text-[11px] font-semibold transition cursor-pointer',
                      opts.yarnStyle === y ? 'bg-ink text-cream' : 'text-ink-soft hover:text-ink',
                    )}
                  >
                    {YARN_STYLE_LABELS[y].label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[10px] font-semibold tracking-wider text-ink-soft uppercase">Layout</span>
              <div className="flex flex-wrap rounded-lg bg-paper p-0.5 ring-1 ring-line">
                {KNIT_PLACEMENT_OPTIONS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => updateOpts({ placement: p.id })}
                    aria-pressed={opts.placement === p.id}
                    title={p.desc}
                    className={cn(
                      'rounded-md px-2 py-1 text-[11px] font-semibold transition cursor-pointer',
                      opts.placement === p.id ? 'bg-ink text-cream' : 'text-ink-soft hover:text-ink',
                    )}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <span className="text-[10px] font-semibold tracking-wider text-ink-soft uppercase">Wool</span>
            <div className="flex items-center gap-1">
              {YARN_SWATCHES.map((sw) => (
                <button
                  key={sw.id}
                  type="button"
                  onClick={() => updateOpts({ baseYarn: sw.hex })}
                  aria-label={sw.label}
                  aria-pressed={opts.baseYarn.toLowerCase() === sw.hex.toLowerCase()}
                  title={sw.label}
                  className={cn(
                    'h-5 w-5 rounded-full border transition cursor-pointer',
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

        <div className="thin-scroll flex-1 overflow-y-auto bg-[#efe6d6] p-4 sm:p-6">
          <div className="mx-auto w-full max-w-[660px]">
            <KnitwearStage
              svgRef={svgRef}
              doc={doc}
              garment={garment}
              frontStyle={sweaterFront}
              quality="modal"
              yarnStyle={opts.yarnStyle}
              baseYarn={opts.baseYarn}
              placement={opts.placement}
              initialZoom={1.15}
            />
          </div>
          <p className="mx-auto mt-3 max-w-[640px] text-center text-[12px] leading-relaxed text-ink-soft">
            Interlocking multi-ply twisted wool stitches with ribbed trims, natural cloth drape and soft studio lighting. Zoom up to
            6× to inspect individual yarn plies and fibers.
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line bg-paper/50 px-5 py-3">
          <span className="text-[11px] text-ink-soft">Visual wool mockup — switch yarn textures, layouts or base wool above.</span>
          <div className="flex flex-wrap gap-2">
            <Link
              to="/garment/$chartId"
              params={{ chartId: doc.id }}
              onClick={onClose}
              className="btn btn-primary px-3.5 py-2 text-xs"
            >
              <Shirt className="h-3.5 w-3.5" /> Open Garment Studio
            </Link>
            <button type="button" onClick={downloadSvg} className="btn btn-outline px-3.5 py-2 text-xs">
              <Download className="h-3.5 w-3.5" /> Download mockup SVG
            </button>
            <button type="button" onClick={onClose} className="btn btn-dark px-3.5 py-2 text-xs">
              Done
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
