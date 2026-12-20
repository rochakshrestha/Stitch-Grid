import { useEffect, useRef } from 'react';
import { Download, Shirt, X } from 'lucide-react';
import type { ChartRecord } from '@stitchgrid/core';
import { cn } from '@/lib/utils';
import { KnitwearStage } from './KnitwearStage';
import type { Garment } from './KnitwearSvg';

interface KnitPreviewModalProps {
  open: boolean;
  onClose: () => void;
  doc: ChartRecord;
  garment: Garment;
  onGarmentChange: (g: Garment) => void;
}

/** Full-size knit mockup preview: chart tiled across a knitted sweater or beanie. */
export function KnitPreviewModal({ open, onClose, doc, garment, onGarmentChange }: KnitPreviewModalProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);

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
    a.download = `${slug}-${garment}-knit-preview.svg`;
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
            <div className="flex rounded-xl bg-paper p-1">
              {(['sweater', 'beanie'] as const).map((g) => (
                <button
                  key={g}
                  type="button"
                  onClick={() => onGarmentChange(g)}
                  aria-pressed={garment === g}
                  className={cn(
                    'rounded-lg px-3 py-1.5 text-xs font-semibold capitalize transition cursor-pointer',
                    garment === g ? 'bg-ink text-cream shadow-[0_2px_0_#0a1517]' : 'text-ink-soft hover:text-ink',
                  )}
                >
                  {g}
                </button>
              ))}
            </div>
            <button type="button" onClick={onClose} className="icon-btn" aria-label="Close knit preview">
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="thin-scroll flex-1 overflow-y-auto bg-[#efe6d6] p-4 sm:p-6">
          <div className="mx-auto w-full max-w-[620px]">
            <KnitwearStage svgRef={svgRef} doc={doc} garment={garment} quality="modal" initialZoom={1.5} />
          </div>
          <p className="mx-auto mt-3 max-w-[620px] text-center text-[12px] leading-relaxed text-ink-soft">
            Every square is knitted as a stockinette V-stitch, with rib-knit cuffs, hem / brim and collar. Use the zoom buttons or
            double-click to zoom into the stitches, drag to pan when zoomed. It’s a visual mockup, not a knitting pattern or gauge chart.
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line bg-paper/50 px-5 py-3">
          <span className="text-[11px] text-ink-soft">Preview before you make it — inspired by modern colorwork design tools.</span>
          <div className="flex gap-2">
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
