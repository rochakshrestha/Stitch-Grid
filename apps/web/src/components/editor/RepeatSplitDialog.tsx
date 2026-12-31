import { useHotkey } from '@tanstack/react-hotkeys';
import { AlertTriangle, CheckCircle2, Info, Layers, ScanSearch, X } from 'lucide-react';
import { REPEAT_TRANSFORM_LABELS, type RepeatDetectionResult } from '@stitchgrid/core';
import { cn } from '@/lib/utils';

interface RepeatSplitDialogProps {
  open: boolean;
  detection: RepeatDetectionResult | null;
  onClose: () => void;
  onSplit: () => void;
}

export function RepeatSplitDialog({ open, detection, onClose, onSplit }: RepeatSplitDialogProps) {
  useHotkey('Escape', onClose, { enabled: open });

  if (!open || !detection?.match) return null;
  const m = detection.match;
  const transformed = m.copies.filter((c) => c.transform !== 'identity');
  const clipped = m.copies.filter((c) => c.clipped);
  const visibleCopies = m.copies.slice(0, 48);

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div className="absolute inset-0 bg-ink/15 backdrop-blur-[1px]" onClick={onClose} />
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="Repeating pattern"
        className="animate-slide-in-right relative flex h-full w-full max-w-[480px] flex-col border-l border-line bg-cream shadow-pop"
      >
        <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-[11px] font-semibold tracking-[0.1em] text-teal uppercase">
              <ScanSearch className="h-3.5 w-3.5" /> Repeating pattern
            </div>
            <h2 className="mt-0.5 font-display text-xl font-semibold">Split into separate layers</h2>
            <p className="mt-0.5 text-xs text-ink-soft">
              Layer “{detection.layerName}” · {m.copies.length} copies of a {m.motifCols} × {m.motifRows} motif
            </p>
          </div>
          <button type="button" onClick={onClose} className="icon-btn" aria-label="Close repeating pattern dialog">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="thin-scroll flex-1 space-y-4 overflow-y-auto px-5 py-4">
          <div className="grid grid-cols-2 gap-2">
            {[
              ['Motif', `${m.motifCols} cols × ${m.motifRows} rows`],
              ['Copies', `${m.repeatCols} across × ${m.repeatRows} down`],
              ['Gap', m.gapCols || m.gapRows ? `${m.gapCols} col / ${m.gapRows} row` : 'none'],
              ['Region', `r${m.row1}–${m.row2} · c${m.col1}–${m.col2}`],
            ].map(([label, value]) => (
              <div key={label} className="rounded-xl border border-line bg-white/70 px-3 py-2">
                <div className="text-[10.5px] font-semibold tracking-wide text-ink-soft uppercase">{label}</div>
                <div className="mt-0.5 text-[12.5px] font-semibold text-ink tabular-nums">{value}</div>
              </div>
            ))}
          </div>

          <div className="rounded-xl border border-line bg-paper/70 px-3 py-2.5 text-[11.5px] leading-relaxed text-ink-soft">
            <span className="block">
              <span className="font-semibold text-ink">Preview on canvas:</span>{' '}
              <span className="inline-flex items-center gap-1">
                <span className="inline-block h-2.5 w-2.5 rounded-[3px] border-2 border-teal bg-teal/15" /> original
              </span>
              <span className="mx-1.5">·</span>
              <span className="inline-flex items-center gap-1">
                <span className="inline-block h-2.5 w-2.5 rounded-[3px] border-2 border-[#6d5bd0] bg-[#6d5bd0]/15" /> mirrored/rotated
              </span>
              <span className="mx-1.5">·</span>
              <span className="inline-flex items-center gap-1">
                <span className="inline-block h-2.5 w-2.5 rounded-[3px] border-2 border-dashed border-[#c98a12] bg-[#c98a12]/15" /> clipped
              </span>
            </span>
          </div>

          {transformed.length > 0 && (
            <div className="rounded-xl border border-[#6d5bd0]/25 bg-[#6d5bd0]/8 p-3 text-[11.5px] leading-relaxed">
              <div className="flex items-center gap-1.5 font-semibold text-[#4e3fa0]">
                <Info className="h-3.5 w-3.5 shrink-0" /> Some copies are mirrored or rotated
              </div>
              <p className="mt-1 text-ink-soft">
                These were matched as transformed copies of the motif and will still get their own layer:
              </p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {transformed.slice(0, 24).map((c) => (
                  <span
                    key={c.index}
                    title={REPEAT_TRANSFORM_LABELS[c.transform]}
                    className="inline-flex items-center rounded-lg border border-[#6d5bd0]/25 bg-white/75 px-2 py-0.5 text-[10.5px] font-semibold text-[#4e3fa0]"
                  >
                    Copy {c.index} · {REPEAT_TRANSFORM_LABELS[c.transform]}
                  </span>
                ))}
                {transformed.length > 24 && (
                  <span className="text-[10.5px] font-semibold text-ink-soft">+{transformed.length - 24} more</span>
                )}
              </div>
            </div>
          )}

          {clipped.length > 0 && (
            <div className="rounded-xl border border-[#c98a12]/30 bg-[#fff8e6] p-3 text-[11.5px] leading-relaxed text-[#6d520f]">
              <div className="flex items-center gap-1.5 font-semibold">
                <Info className="h-3.5 w-3.5 shrink-0" /> Partially clipped {clipped.length === 1 ? 'copy' : 'copies'} at the chart edge
              </div>
              <p className="mt-1">
                {clipped
                  .slice(0, 12)
                  .map((c) => `Copy ${c.index} (${c.cols}×${c.rows} visible)`)
                  .join(', ')}
                {clipped.length > 12 ? ` and ${clipped.length - 12} more` : ''}. Only the visible cells are moved to
                {clipped.length === 1 ? ' that layer' : ' those layers'}; the missing part lies outside the chart.
              </p>
            </div>
          )}

          {!detection.splittable ? (
            <div className="flex items-start gap-2 rounded-xl border border-coral/30 bg-coral-soft p-3 text-[11.5px] leading-relaxed text-coral-dark">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>
                <span className="block font-semibold">This repeat can't be split right now.</span>
                {detection.splitReason ?? 'The chart does not have enough free layers.'}
              </span>
            </div>
          ) : (
            <div className="flex items-start gap-2 rounded-xl border border-teal/25 bg-teal-soft/55 p-3 text-[11.5px] leading-relaxed text-teal-dark">
              <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>
                Splitting creates <span className="font-semibold">{m.copies.length} layers</span>: Copy 1 reuses “
                {detection.layerName}”, and copies 2–{m.copies.length} become new layers above it. Each copy can then be
                moved, hidden, recolored or merged on its own. The visible chart stays identical, and one Undo restores the
                single-layer pattern.
              </span>
            </div>
          )}

          <div>
            <div className="mb-1.5 flex items-center justify-between text-[11px] font-semibold text-ink-soft">
              <span>Copies (top → bottom, left → right)</span>
              <span className="tabular-nums">{m.copies.length} total</span>
            </div>
            <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
              {visibleCopies.map((c) => (
                <div
                  key={c.index}
                  className={cn(
                    'flex items-center justify-between gap-2 rounded-lg border px-2 py-1 text-[10.5px]',
                    c.transform !== 'identity'
                      ? 'border-[#6d5bd0]/25 bg-[#6d5bd0]/6 text-[#4e3fa0]'
                      : c.clipped
                        ? 'border-[#c98a12]/30 bg-[#fff8e6] text-[#6d520f]'
                        : 'border-line bg-white/70 text-ink-soft',
                  )}
                >
                  <span className="font-semibold text-ink">Copy {c.index}</span>
                  <span className="truncate tabular-nums">
                    r{c.row1}–{c.row2} c{c.col1}–{c.col2}
                  </span>
                  <span className="shrink-0 font-semibold">
                    {c.transform === 'identity' ? (c.clipped ? 'clipped' : 'original') : REPEAT_TRANSFORM_LABELS[c.transform]}
                  </span>
                </div>
              ))}
            </div>
            {m.copies.length > visibleCopies.length && (
              <p className="mt-1.5 text-[10.5px] text-ink-soft">
                Showing the first {visibleCopies.length} of {m.copies.length} copies.
              </p>
            )}
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-line px-5 py-3.5">
          <button type="button" onClick={onClose} className="btn btn-outline px-3.5 py-2 text-xs">
            Cancel
          </button>
          <button
            type="button"
            disabled={!detection.splittable}
            onClick={onSplit}
            title={detection.splittable ? `Create ${m.copies.length} layers` : detection.splitReason ?? 'Cannot split'}
            className="btn btn-primary px-4 py-2 text-xs disabled:cursor-not-allowed disabled:opacity-45"
          >
            <Layers className="h-3.5 w-3.5" /> Split into {m.copies.length} {m.copies.length === 1 ? 'layer' : 'layers'}
          </button>
        </div>
      </aside>
    </div>
  );
}
