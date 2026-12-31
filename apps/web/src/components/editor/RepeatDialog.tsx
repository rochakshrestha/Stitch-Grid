import { useEffect, useState } from 'react';
import { useHotkey } from '@tanstack/react-hotkeys';
import { LayoutGrid, X } from 'lucide-react';
import type { RectSelection } from '@/lib/selection';

interface RepeatDialogProps {
  open: boolean;
  onClose: () => void;
  selection: RectSelection | null;
  chartWidth: number;
  chartHeight: number;
  onApply: (opts: { repeatCols: number; repeatRows: number; gapCols: number; gapRows: number; direction: 'ltr' | 'rtl' }) => void;
}

export function RepeatDialog({ open, onClose, selection, chartWidth, chartHeight, onApply }: RepeatDialogProps) {
  const [repeatCols, setRepeatCols] = useState(2);
  const [repeatRows, setRepeatRows] = useState(1);
  const [gapCols, setGapCols] = useState(0);
  const [gapRows, setGapRows] = useState(0);
  const [direction, setDirection] = useState<'ltr' | 'rtl'>('ltr');

  useEffect(() => {
    if (!open) return;
    setRepeatCols(2);
    setRepeatRows(1);
    setGapCols(0);
    setGapRows(0);
    setDirection('ltr');
    // Reset when the dialog opens; escape is handled by useHotkey below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useHotkey('Escape', onClose, { enabled: open });

  if (!open || !selection) return null;
  const w = selection.col2 - selection.col1 + 1;
  const h = selection.row2 - selection.row1 + 1;
  const totalW = w * repeatCols + gapCols * (repeatCols - 1);
  const totalH = h * repeatRows + gapRows * (repeatRows - 1);
  const availableW = direction === 'rtl' ? selection.col2 : chartWidth - selection.col1 + 1;
  const availableH = chartHeight - selection.row1 + 1;
  const clippedW = Math.min(totalW, availableW);
  const clippedH = Math.min(totalH, availableH);
  const willClip = totalW > availableW || totalH > availableH;
  const noCopies = repeatCols === 1 && repeatRows === 1;

  const clampInt = (value: number, min: number, max: number) => Math.max(min, Math.min(max, Math.floor(Number.isFinite(value) ? value : min)));

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-ink/40 backdrop-blur-sm" onClick={onClose} />
      <div className="animate-pop relative w-full max-w-md rounded-3xl border border-line bg-cream p-5 shadow-pop" role="dialog" aria-label="Repeat selection">
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 text-[11px] font-semibold tracking-[0.1em] text-teal uppercase">
              <LayoutGrid className="h-3.5 w-3.5" /> Repeat motif
            </div>
            <h2 className="mt-0.5 font-display text-xl font-semibold">Tile this section</h2>
            <p className="mt-0.5 text-xs text-ink-soft">
              {w} × {h} cells · anchored at row {selection.row1}, col {selection.col1}
            </p>
          </div>
          <button type="button" onClick={onClose} className="icon-btn" aria-label="Close repeat dialog">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-3">
          <label className="block">
            <span className="label">Across (incl. original)</span>
            <input
              type="number"
              min={1}
              max={100}
              className="input px-3 py-2 text-sm font-semibold"
              value={repeatCols}
              onChange={(e) => setRepeatCols(clampInt(Number(e.target.value), 1, 100))}
            />
          </label>
          <label className="block">
            <span className="label">Down (incl. original)</span>
            <input
              type="number"
              min={1}
              max={100}
              className="input px-3 py-2 text-sm font-semibold"
              value={repeatRows}
              onChange={(e) => setRepeatRows(clampInt(Number(e.target.value), 1, 100))}
            />
          </label>
          <label className="block">
            <span className="label">Gap columns</span>
            <input
              type="number"
              min={0}
              max={40}
              className="input px-3 py-2 text-sm font-semibold"
              value={gapCols}
              onChange={(e) => setGapCols(clampInt(Number(e.target.value), 0, 40))}
            />
          </label>
          <label className="block">
            <span className="label">Gap rows</span>
            <input
              type="number"
              min={0}
              max={40}
              className="input px-3 py-2 text-sm font-semibold"
              value={gapRows}
              onChange={(e) => setGapRows(clampInt(Number(e.target.value), 0, 40))}
            />
          </label>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <span className="text-[10.5px] font-semibold text-ink-soft">Horizontal direction</span>
            <div className="inline-flex rounded-lg border border-line bg-white p-0.5" role="group" aria-label="Horizontal repeat direction">
              {(
                [
                  ['ltr', 'L → R'],
                  ['rtl', 'R → L'],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setDirection(value)}
                  aria-pressed={direction === value}
                  className={
                    direction === value
                      ? 'rounded-md bg-ink px-2 py-1 text-[10.5px] font-bold text-cream'
                      : 'rounded-md px-2 py-1 text-[10.5px] font-semibold text-ink-soft transition hover:text-ink'
                  }
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          <div className="flex flex-wrap gap-1.5">
          {[
            ['1×2', 2, 1],
            ['2×1', 1, 2],
            ['2×2', 2, 2],
            ['3×3', 3, 3],
          ].map(([label, c, r]) => (
            <button
              key={label as string}
              type="button"
              onClick={() => {
                setRepeatCols(c as number);
                setRepeatRows(r as number);
              }}
              className="rounded-lg border border-line bg-white/70 px-2.5 py-1 text-[11px] font-semibold text-ink-soft transition hover:border-line-strong hover:text-ink cursor-pointer"
            >
              {label}
            </button>
          ))}
          </div>
        </div>

        <div className="mt-4 rounded-xl border border-line bg-paper/70 px-3 py-2.5 text-[11.5px] leading-relaxed text-ink-soft">
          Tiled footprint: <span className="font-semibold text-ink">{totalW} × {totalH} cells</span>
          {willClip ? (
            <span className="block text-coral-dark">
              The chart edge clips this to {clippedW} × {clippedH} cells — shrink the repeat or gap to keep every copy whole.
            </span>
          ) : (
            <span className="block">Every copy fits inside the {chartWidth} × {chartHeight} chart.</span>
          )}
          <span className="block">
            The original section stays in place; copies are placed to the {direction === 'rtl' ? 'left' : 'right'} and below without overlapping.
          </span>
        </div>

        <div className="mt-4 flex items-center justify-end gap-2">
          <button type="button" onClick={onClose} className="btn btn-outline px-3.5 py-2 text-xs">
            Cancel
          </button>
          <button
            type="button"
            disabled={noCopies}
            onClick={() => onApply({ repeatCols, repeatRows, gapCols, gapRows, direction })}
            className="btn btn-primary px-4 py-2 text-xs"
          >
            <LayoutGrid className="h-3.5 w-3.5" /> Tile section
          </button>
        </div>
      </div>
    </div>
  );
}
